#!/bin/bash
# One-time setup for the vLLM judges (trailercut.spoiler_video): a separate venv, .venv-vllm, so vLLM's torch pin
# never touches the main .venv. Runs on a GPU node because the wheel has to match the node's CUDA driver
# (vLLM's default wheels are CUDA 13.0 and need driver >= 580; older drivers get the CUDA 12.9 wheel).
# Also downloads the model weights (~37 GB, FP8) to $HF_HOME on scratch and checks the inputs with a dry run.
# Needs internet on the compute node. Safe to rerun.
#   sbatch --export=NONE --account=<account> hpc/setup_vllm.sbatch
#   BF16 weights too (~72 GB, H200 only):
#     sbatch --export=NONE,SV_MODEL=Qwen/Qwen3.6-35B-A3B --account=<account> hpc/setup_vllm.sbatch
#SBATCH --job-name=tc-setupvllm
#SBATCH --gres=gpu:1
#SBATCH --constraint="h200|l40s"
#SBATCH --cpus-per-task=8
#SBATCH --mem=32GB
#SBATCH --time=01:30:00
#SBATCH --output=logs/%x_%j.out
#SBATCH --error=logs/%x_%j.err

set -euo pipefail
cd "$SLURM_SUBMIT_DIR"
source hpc/env.sh
export PATH=$HOME/.local/bin:$PATH
command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh
# caches that default to $HOME go to scratch
export VLLM_CACHE_ROOT=$REPO/.cache/vllm TRITON_CACHE_DIR=$REPO/.cache/triton XDG_CACHE_HOME=$REPO/.cache
export FLASHINFER_WORKSPACE_BASE=$REPO/.cache

VLLM_VERSION=0.32.0   # >= 0.19 per the model card; 0.32 is the newest release with CUDA 12.9 wheels too
VENV=$REPO/.venv-vllm
VPY=$VENV/bin/python
echo "setup on $(hostname), $(date)"
nvidia-smi --query-gpu=name,driver_version,memory.total --format=csv
DRIVER=$(nvidia-smi --query-gpu=driver_version --format=csv,noheader | head -1 | cut -d. -f1)

# uv's own Python build, not the system one: Triton compiles a small C helper at startup and needs Python.h,
# which the node's system python3.12 doesn't ship (the first run failed in triton's cuda_utils.c build)
[ -x "$VPY" ] || uv venv --python 3.12 --python-preference only-managed "$VENV"
INC=$("$VPY" -c 'import sysconfig; print(sysconfig.get_paths()["include"])')
[ -f "$INC/Python.h" ] && echo "Python.h ok: $INC" || { echo "no Python.h under $INC: Triton can't build its helper"; exit 1; }
command -v gcc >/dev/null && echo "gcc: $(gcc --version | head -1)" || echo "no gcc on this node"
if [ "$DRIVER" -ge 580 ]; then
  echo "driver $DRIVER: CUDA 13.0 wheel"
  VIRTUAL_ENV=$VENV uv pip install "vllm==$VLLM_VERSION" --torch-backend=cu130
else
  echo "driver $DRIVER: CUDA 12.9 wheel"
  VIRTUAL_ENV=$VENV uv pip install \
    "https://github.com/vllm-project/vllm/releases/download/v$VLLM_VERSION/vllm-$VLLM_VERSION+cu129-cp38-abi3-manylinux_2_28_x86_64.whl" \
    --torch-backend=cu129
fi
# the repo's own code, without its heavy deps (torch, CLIP, ...): spoiler_video only needs these
VIRTUAL_ENV=$VENV uv pip install --no-deps -e .
VIRTUAL_ENV=$VENV uv pip install pandas pyarrow tqdm pillow static-ffmpeg ninja
# FlashInfer compiles kernels on first use and needs ninja on PATH (the job scripts add the venv's bin too)
export PATH=$VENV/bin:$PATH
command -v ninja >/dev/null || { echo "ninja missing after install"; exit 1; }
command -v ffmpeg >/dev/null || $VPY -c "import static_ffmpeg; static_ffmpeg.add_paths()"

$VPY - <<'EOF'
import torch, vllm, transformers
print("vllm", vllm.__version__, "torch", torch.__version__, "cuda", torch.version.cuda,
      "transformers", transformers.__version__, "gpu ok", torch.cuda.is_available())
from vllm.sampling_params import StructuredOutputsParams   # the structured-outputs API spoiler_video uses
EOF

MODEL=${SV_MODEL:-Qwen/Qwen3.6-35B-A3B-FP8}
$VPY -c "from huggingface_hub import snapshot_download as s; print(s('$MODEL'))"
[ "$MODEL" = Qwen/Qwen3.6-35B-A3B-FP8 ] || $VPY -c "from huggingface_hub import snapshot_download as s; s('Qwen/Qwen3.6-35B-A3B-FP8')"

# inputs check without the model: one real and one mismatch pilot piece, real chat template and token counts
SPOILER_VIDEO_MODEL=$MODEL $VPY -m trailercut.spoiler_video --dry --exact | grep -E "^tt|^frames|^tokens|letters map"
echo "vLLM env ready: $VENV ($(date))"

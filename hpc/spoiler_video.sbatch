#!/bin/bash
# GPU job: Qwen3.6-35B-A3B (vLLM, FP8) rates how exposed each plot point is in every 30 s trailer piece, from the
# frames, the Whisper transcript and stills of the matched film shots (trailercut.spoiler_video).
# Needs, once: hpc/setup_vllm.sbatch (its own venv + weights); data/trailers/*.mp4, data/cache/trailer_asr*/,
# the film keyframes (data/movienet/frames) and data/cache/plot_judge/inputs.json on scratch;
# data/features/spoiler_pilot.json in the checkout. Saves per trailer, so a requeue or resubmit resumes.
#   pilot (100 trailers, ~520 pieces; one GPU, about 20-30 min on an H200, about an hour on an L40S):
#     sbatch --export=NONE --array=0 --time=01:30:00 --account=<account> hpc/spoiler_video.sbatch
#   a quick look first (3 trailers):
#     sbatch --export=NONE,SV_LIMIT=3 --array=0 --time=00:40:00 --account=<account> hpc/spoiler_video.sbatch
#   ablation, e.g. no transcript (own arm, cache and csv; colon-separate several: transcript:keyframes):
#     sbatch --export=NONE,SV_WITHOUT=transcript --array=0 --time=01:30:00 --account=<account> hpc/spoiler_video.sbatch
#   all 813 trailers (~4,060 pieces), 2 GPUs (only once the pilot passes its bars):
#     sbatch --export=NONE,SV_SET=all,SV_SHARDS=2 --array=0-1 --account=<account> hpc/spoiler_video.sbatch
#   H200 only: add --constraint=h200. BF16 weights on an H200: SV_MODEL=Qwen/Qwen3.6-35B-A3B (own setup download).
#SBATCH --job-name=tc-spoilvid
#SBATCH --gres=gpu:1
#SBATCH --constraint="h200|l40s"
#SBATCH --cpus-per-task=16
#SBATCH --mem=64GB
#SBATCH --time=03:00:00
#SBATCH --requeue
#SBATCH --output=logs/%x_%A_%a.out
#SBATCH --error=logs/%x_%A_%a.err

set -euo pipefail
cd "$SLURM_SUBMIT_DIR"
source hpc/env.sh
echo "job $SLURM_JOB_ID task ${SLURM_ARRAY_TASK_ID:-0} on $(hostname), started $(date)"
nvidia-smi --query-gpu=name,driver_version,memory.total --format=csv
# caches that default to $HOME go to scratch
export VLLM_CACHE_ROOT=$REPO/.cache/vllm TRITON_CACHE_DIR=$REPO/.cache/triton XDG_CACHE_HOME=$REPO/.cache
export FLASHINFER_WORKSPACE_BASE=$REPO/.cache
VPY=$REPO/.venv-vllm/bin/python
[ -x "$VPY" ] || { echo "no vLLM env: run hpc/setup_vllm.sbatch once"; exit 1; }
# FlashInfer builds its sampling kernel on first use and calls `ninja` by name: the venv's bin has it (pip
# package ninja), and the node's PATH does not. Fail now, not after the 35B model has loaded.
export PATH=$REPO/.venv-vllm/bin:$PATH
export PATH=$PATH:$HOME/.local/bin   # uv, for the one-line fix below on an env set up before ninja was added
command -v ninja >/dev/null || VIRTUAL_ENV=$REPO/.venv-vllm uv pip install ninja
command -v ninja >/dev/null || { echo "no ninja in .venv-vllm: rerun hpc/setup_vllm.sbatch"; exit 1; }
if [ -n "${SV_MODEL:-}" ]; then export SPOILER_VIDEO_MODEL=$SV_MODEL; fi

SET=${SV_SET:-pilot}; LIMIT=${SV_LIMIT:-0}; SHARDS=${SV_SHARDS:-1}; BATCH=${SV_BATCH:-8}
# SV_IDS=tt1:tt2 and SV_WITHOUT=a:b are colon-separated: --export splits on commas
WITHOUT=${SV_WITHOUT:+--without ${SV_WITHOUT//:/ }}
$VPY -m trailercut.spoiler_video --"$SET" --shard "${SLURM_ARRAY_TASK_ID:-0}" --shards "$SHARDS" --limit "$LIMIT" \
  --batch "$BATCH" ${SV_IDS:+--ids "${SV_IDS//:/,}"} $WITHOUT
$VPY -m trailercut.spoiler_video --collect $WITHOUT
echo "finished $(date)"

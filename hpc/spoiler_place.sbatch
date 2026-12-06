#!/bin/bash
# GPU job: Qwen3-32B places each plot point on its film's timeline from the subtitles (trailercut.spoiler_place).
# Text only. Needs data/cache/spoiler_place/inputs.json, built on the laptop
# (python -m trailercut.spoiler_place --inputs [--all]) and copied up. Prompts run up to ~31k tokens (Qwen3-32B's
# native 32k, no YaRN), one film at a time. 32B in bf16 is ~64 GB of weights, so H200 only. Saves per film, so a
# requeue resumes.
#   pilot check (5 films, read the answers):
#     sbatch --export=NONE,PLACE_LIMIT=5 --array=0 --time=00:40:00 --account=<account> hpc/spoiler_place.sbatch
#   pilot (100 films):
#     sbatch --export=NONE --array=0 --time=03:00:00 --account=<account> hpc/spoiler_place.sbatch
#   all films with subtitles (inputs built with --all), 4 shards:
#     sbatch --export=NONE,PLACE_SHARDS=4 --array=0-3 --account=<account> hpc/spoiler_place.sbatch
#SBATCH --job-name=tc-place
#SBATCH --gres=gpu:1
#SBATCH --constraint="h200"
#SBATCH --cpus-per-task=8
#SBATCH --mem=96GB
#SBATCH --time=08:00:00
#SBATCH --requeue
#SBATCH --output=logs/%x_%A_%a.out
#SBATCH --error=logs/%x_%A_%a.err

set -euo pipefail
cd "$SLURM_SUBMIT_DIR"
source hpc/env.sh
echo "job $SLURM_JOB_ID task $SLURM_ARRAY_TASK_ID on $(hostname), started $(date)"
nvidia-smi --query-gpu=name,memory.total --format=csv
export PATH=$HOME/.local/bin:$PATH
$PY -c "import transformers, accelerate" 2>/dev/null || VIRTUAL_ENV=$UV_PROJECT_ENVIRONMENT uv pip install -e ".[hpc,judge]"

LIMIT=${PLACE_LIMIT:-0}; SHARDS=${PLACE_SHARDS:-1}
$PY -m trailercut.spoiler_place --shard "$SLURM_ARRAY_TASK_ID" --shards "$SHARDS" --limit "$LIMIT"
$PY -m trailercut.spoiler_place --collect
echo "finished $(date)"

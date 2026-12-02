#!/bin/bash
# GPU job: Qwen3-32B rates how much each part of a film's plot gives away (trailercut.plot_judge).
# Text only. Needs data/cache/plot_judge/inputs.json, built on the laptop (python -m trailercut.plot_judge --inputs)
# and copied up. 32B in bf16 is ~64 GB of weights, so H200 only. Saves per film, so a requeue resumes.
#   pilot (5 films, read the answers):
#     sbatch --export=NONE,PLOT_JOB=paras,PLOT_LIMIT=5 --array=0 --account=<account> hpc/plot_judge.sbatch
#   paragraph levels (297 films; run first, it also downloads the weights):
#     sbatch --export=NONE,PLOT_JOB=paras --array=0 --account=<account> hpc/plot_judge.sbatch
#   plot points (815 films, long prompts), 2 shards:
#     sbatch --export=NONE,PLOT_JOB=points,PLOT_SHARDS=2 --array=0-1 --account=<account> hpc/plot_judge.sbatch
#SBATCH --job-name=tc-plotjudge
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

JOB=${PLOT_JOB:-paras}; LIMIT=${PLOT_LIMIT:-0}; SHARDS=${PLOT_SHARDS:-1}
$PY -m trailercut.plot_judge --job "$JOB" --shard "$SLURM_ARRAY_TASK_ID" --shards "$SHARDS" --limit "$LIMIT"
$PY -m trailercut.plot_judge --job "$JOB" --collect
echo "finished $(date)"

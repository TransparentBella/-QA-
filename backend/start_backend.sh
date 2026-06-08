#!/usr/bin/env bash
set -e

cd /data4/mjz/project/sport-artistic/IceArtBench/annotation_tool/QA/backend

source .venv/bin/activate

export ICEARTBENCH_ROOT=/data4/mjz/project/sport-artistic/IceArtBench
export ICEARTBENCH_DATA_DIR=/data4/mjz/project/sport-artistic/IceArtBench/data
export ICEARTBENCH_MEDIA_DIR=/data4/mjz/project/sport-artistic/IceArtBench/data
export APP_JWT_SECRET='IceArtBench_QA_2026_your_random_secret_8f3k27x'

python -m uvicorn app.main:app --host 127.0.0.1 --port 8899
#!/usr/bin/env bash
set -e

cd /data4/mjz/project/sport-artistic/IceArtBench/annotation_tool/QA/frontend

source /opt/conda/etc/profile.d/conda.sh
conda activate qa-node

npm run dev -- --host 127.0.0.1 --port 5173
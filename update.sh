#!/bin/sh
# Pull the latest Quire from GitHub and rebuild. Your books (./data) are not touched.
set -e
cd "$(dirname "$0")"
git pull --ff-only
mkdir -p data
docker compose up -d --build
sleep 3
docker logs --tail 3 quire

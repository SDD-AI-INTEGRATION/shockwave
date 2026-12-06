FROM python:3.13-slim-trixie@sha256:168d3a5d10f2152f8e8d77b6843ac82c22a846cfefeef7afdf9aa630404e82a7
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
RUN apt-get update && apt-get upgrade -y && apt-get install -y --no-install-recommends clamav-daemon clamav-freshclam libgl1 libgomp1 libglib2.0-0t64 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
# Install and verify the worker dependencies before removing the build-only installer
# and the bundled wheel which could reinstall its private copies at runtime.
RUN python -m pip install -r requirements.txt && python -m pip check \
    && python -m pip uninstall -y pip \
    && rm -rf /usr/local/lib/python3.13/ensurepip \
    && useradd --create-home worker
RUN mkdir -p /home/worker/.paddlex /home/worker/.paddleocr && chown -R worker:worker /home/worker
COPY worker.py extraction.py clamd-service.sh ./
USER worker
CMD ["python", "worker.py"]

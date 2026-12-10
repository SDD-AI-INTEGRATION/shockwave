FROM python:3.13-slim-trixie
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
RUN apt-get update && apt-get upgrade -y && apt-get install -y --no-install-recommends clamav-daemon clamav-freshclam libgl1 libgomp1 libglib2.0-0t64 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
# Keep all worker functionality. Validate installed package versions and dependency
# resolution; remove only the build-time installer and its bundled bootstrap wheel.
RUN python -m pip install --upgrade -r requirements.txt \
    && python -m pip check \
    && python -c "from importlib.metadata import version; from packaging.version import Version; expected={'msgpack':'1.2.3','setuptools':'78.1.1','urllib3':'2.8.0'}; print({k:version(k) for k in expected}); assert all(Version(version(k)) >= Version(v) for k,v in expected.items())" \
    && python -m pip uninstall -y pip \
    && rm -rf /usr/local/lib/python3.13/ensurepip \
    && useradd --create-home worker
RUN mkdir -p /home/worker/.paddlex /home/worker/.paddleocr && chown -R worker:worker /home/worker
COPY worker.py extraction.py clamd-service.sh ./
USER worker
CMD ["python", "worker.py"]

# PaddlePaddle ships manylinux wheels: retain glibc and Python 3.13.
# The Wolfi distribution supplies signed, continuously updated packages.
FROM cgr.dev/chainguard/wolfi-base:latest
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PATH=/opt/venv/bin:$PATH
RUN apk upgrade --no-cache \
    && apk add --no-cache python-3.13 libgomp libstdc++ libgcc libglvnd glib \
    && python3.13 -m venv /opt/venv
WORKDIR /app
COPY requirements.txt .
# Preserve all OCR libraries and their version constraints. Verify the resolved
# environment and do not ship the venv's build-only pip installation.
RUN python -m pip install --upgrade -r requirements.txt \
    && python -m pip check \
    && python -c "from importlib.metadata import version; from packaging.version import Version; expected={'msgpack':'1.2.3','setuptools':'78.1.1','urllib3':'2.8.0'}; print({k:version(k) for k in expected}); assert all(Version(version(k)) >= Version(v) for k,v in expected.items())" \
    && python -m pip uninstall -y pip \
    && addgroup -g 1000 worker \
    && adduser -D -H -u 1000 -G worker -h /home/worker worker \
    && mkdir -p /home/worker/.paddlex /home/worker/.paddleocr \
    && chown -R 1000:1000 /home/worker
ENV HOME=/home/worker
COPY worker.py extraction.py ./
USER worker
CMD ["python", "worker.py"]

# PDF to Word — Smart Document Converter API
# Python 3.12 + FastAPI + LibreOffice headless (best fidelity) +
# PyMuPDF + python-docx fallback. No file is retained after a request.

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    # LibreOffice needs a writable home even in headless mode.
    HOME=/tmp

WORKDIR /app

# LibreOffice Writer (the conversion engine) + fonts covering Latin,
# Urdu (Nastaliq) and Arabic scripts, so those documents convert legibly.
# --no-install-recommends keeps the image as small as LibreOffice allows
# (expect ~700 MB–1 GB; this is the honest cost of real layout fidelity).
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      libreoffice-writer \
      fonts-dejavu-core \
      fonts-noto-core \
      fonts-noto-ui-core \
      fonts-naskh \
      fonts-noto-nastaliq-urdu \
 && apt-get clean \
 && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY main.py .

# Non-root user; /tmp is writable for LibreOffice + per-request temp dirs.
RUN useradd -m appuser && chown -R appuser:appuser /app
USER appuser

EXPOSE 8000

# Restrict CORS in production with ALLOWED_ORIGINS, e.g.
#   -e ALLOWED_ORIGINS="https://your-app.example.com"
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]

FROM python:3.12-slim
WORKDIR /app
COPY services/llm-server/requirements.txt .
COPY offline/wheels /wheels
RUN (pip install --no-cache-dir --no-index --find-links=/wheels -r requirements.txt \
  || (apt-get update && apt-get install -y --no-install-recommends build-essential cmake && rm -rf /var/lib/apt/lists/* \
      && pip install --no-cache-dir --find-links=/wheels -r requirements.txt)) \
  && rm -rf /wheels
COPY services/llm-server/ .
EXPOSE 8003
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8003"]

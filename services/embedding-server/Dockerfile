FROM python:3.12-slim
WORKDIR /app
ENV HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1
COPY services/embedding-server/requirements.txt .
COPY offline/wheels /wheels
RUN (pip install --no-cache-dir --no-index --find-links=/wheels -r requirements.txt \
  || pip install --no-cache-dir --extra-index-url https://download.pytorch.org/whl/cpu -r requirements.txt) \
  && rm -rf /wheels
COPY services/embedding-server/ .
EXPOSE 8002
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8002"]

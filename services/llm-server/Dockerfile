FROM python:3.12-slim
WORKDIR /app
COPY services/llm-server/requirements.txt .
COPY offline/wheels /wheels
RUN if [ -n "$(ls -A /wheels 2>/dev/null)" ]; then \
      pip install --no-cache-dir --no-index --find-links=/wheels -r requirements.txt; \
    else \
      pip install --no-cache-dir -r requirements.txt; \
    fi && rm -rf /wheels
COPY services/llm-server/ .
EXPOSE 8003
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8003"]

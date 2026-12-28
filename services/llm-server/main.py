import asyncio
import os
import time
import uuid
import psutil
from typing import List, Optional
from fastapi import FastAPI, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

app = FastAPI(title="Enterprise Local LLM Server (llama.cpp)", version="1.0.0")

MODEL_PATH = os.getenv("LLM_MODEL_PATH", "/models/llm/qwen2.5-14b-instruct-q4_k_m.gguf")
N_CTX = int(os.getenv("LLM_CONTEXT_SIZE", "8192"))
N_THREADS = int(os.getenv("LLM_THREADS", str(os.cpu_count() or 8)))
MAX_CONCURRENT = int(os.getenv("LLM_MAX_CONCURRENT", "4"))

_semaphore = asyncio.Semaphore(MAX_CONCURRENT)
_llm = None

if os.path.isfile(MODEL_PATH):
    try:
        from llama_cpp import Llama
        _llm = Llama(model_path=MODEL_PATH, n_ctx=N_CTX, n_threads=N_THREADS, verbose=False)
    except Exception:
        _llm = None


class ChatMessage(BaseModel):
    role: str
    content: str


class GenerateRequest(BaseModel):
    messages: List[ChatMessage]
    max_tokens: int = 768
    temperature: float = 0.2
    stream: bool = False


def get_model_state() -> str:
    if _llm is not None:
        return "MODEL_READY"
    if not os.path.isfile(MODEL_PATH):
        return "MODEL_NOT_CONFIGURED"
    return "MODEL_UNAVAILABLE"


@app.get("/health")
def health():
    vm = psutil.virtual_memory()
    state = get_model_state()
    return {
        "status": "ok" if state == "MODEL_READY" else "degraded",
        "state": state,
        "service": "llm-server",
        "model_loaded": _llm is not None,
        "model_path": MODEL_PATH,
        "max_concurrent": MAX_CONCURRENT,
        "threads": N_THREADS,
        "ram_total_gb": round(vm.total / (1024**3), 2),
        "ram_used_percent": vm.percent,
        "cpu_percent": psutil.cpu_percent(interval=0.1),
    }


@app.post("/generate")
async def generate(req: GenerateRequest):
    start = time.time()
    correlation_id = str(uuid.uuid4())
    state = get_model_state()
    if _llm is None:
        raise HTTPException(
            status_code=503,
            detail={
                "error_code": state,
                "message": f"LLM model is not loaded ({MODEL_PATH})",
                "correlation_id": correlation_id,
            },
        )
    try:
        await asyncio.wait_for(_semaphore.acquire(), timeout=30.0)
    except asyncio.TimeoutError:
        raise HTTPException(
            status_code=503,
            detail={
                "error_code": "MODEL_OVERLOADED",
                "message": "LLM inference queue is full; please retry",
                "correlation_id": correlation_id,
            },
        )

    try:

        formatted = [{"role": m.role, "content": m.content} for m in req.messages]
        if req.stream:
            def event_stream():
                for chunk in _llm.create_chat_completion(
                    messages=formatted,
                    max_tokens=req.max_tokens,
                    temperature=req.temperature,
                    stream=True,
                ):
                    delta = chunk["choices"][0]["delta"].get("content", "")
                    if delta:
                        yield f"data: {delta}\n\n"
                yield "data: [DONE]\n\n"
            return StreamingResponse(event_stream(), media_type="text/event-stream")

        out = _llm.create_chat_completion(
            messages=formatted,
            max_tokens=req.max_tokens,
            temperature=req.temperature,
        )
        text = out["choices"][0]["message"]["content"]
        usage = out.get("usage", {})
        return {
            "text": text,
            "tokens_generated": usage.get("completion_tokens", 0),
            "latency_ms": int((time.time() - start) * 1000),
        }
    finally:
        _semaphore.release()


@app.post("/benchmark")
async def benchmark():
    start = time.time()
    res = await generate(
        GenerateRequest(
            messages=[
                {"role": "system", "content": "You are a Persian enterprise assistant."},
                {"role": "user", "content": "شرایط دریافت تسهیلات پرسنلی چیست؟"},
            ],
            max_tokens=128,
        )
    )
    elapsed = max(0.001, time.time() - start)
    tokens = res.get("tokens_generated", 0)
    return {
        "latency_ms": int(elapsed * 1000),
        "tokens_generated": tokens,
        "tokens_per_second": round(tokens / elapsed, 2),
        "ram_used_percent": psutil.virtual_memory().percent,
        "cpu_percent": psutil.cpu_percent(interval=0.1),
    }

import asyncio
import json
import uuid
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from app.database import async_session
from app.models.compilation_log import CompilationLog
from app.redis import get_redis

router = APIRouter()


@router.websocket("/ws/compile/{task_id}")
async def ws_compile(websocket: WebSocket, task_id: str):
    await websocket.accept()

    # Если результат уже готов — отдаём сразу
    async with async_session() as session:
        log = await session.get(CompilationLog, uuid.UUID(task_id))
        if log and log.status != "pending":
            await websocket.send_text(json.dumps({
                "type": "result",
                "task_id": task_id,
                "status": log.status,
                "logs": log.logs,
                "firmware_size_bytes": log.firmware_size_bytes,
            }))
            await websocket.close()
            return

    # Подписка на Redis-канал
    r = await get_redis()
    pubsub = r.pubsub()
    await pubsub.subscribe(f"compile:{task_id}")

    async def listen():
        try:
            async for message in pubsub.listen():
                if message["type"] == "message":
                    await websocket.send_text(message["data"])
        except asyncio.CancelledError:
            pass

    listen_task = asyncio.create_task(listen())

    try:
        while True:
            try:
                await websocket.receive_text()
            except WebSocketDisconnect:
                break
    finally:
        listen_task.cancel()
        await pubsub.unsubscribe(f"compile:{task_id}")
        await pubsub.close()
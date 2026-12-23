import json
import uuid
import asyncio
import traceback
import aio_pika
from app.config import settings
from app.database import async_session
from app.models.compilation_log import CompilationLog
from app.redis import publish_compile_result

_connection = None
_channel = None


async def get_channel():
    global _connection, _channel
    if _channel is None or _channel.is_closed:
        _connection = await aio_pika.connect_robust(settings.RABBITMQ_URL)
        _channel = await _connection.channel()
        await _channel.declare_queue(settings.RABBITMQ_COMPILE_QUEUE, durable=True)
        await _channel.declare_queue(settings.RABBITMQ_RESULT_QUEUE, durable=True)
    return _channel


async def publish_task(task: dict):
    channel = await get_channel()
    message = aio_pika.Message(
        body=json.dumps(task).encode(),
        content_type="application/json",
        delivery_mode=aio_pika.DeliveryMode.PERSISTENT,
    )
    await channel.default_exchange.publish(
        message, routing_key=settings.RABBITMQ_COMPILE_QUEUE
    )


async def start_consumer():
    while True:
        try:
            conn = await aio_pika.connect_robust(settings.RABBITMQ_URL)
            channel = await conn.channel()
            await channel.set_qos(prefetch_count=10)
            queue = await channel.declare_queue(settings.RABBITMQ_RESULT_QUEUE, durable=True)
            print("RabbitMQ consumer started, listening on", settings.RABBITMQ_RESULT_QUEUE)
            async with queue.iterator() as it:
                async for message in it:
                    try:
                        result = json.loads(message.body)
                        await save_result(result)
                    except Exception as e:
                        print("Consumer message error:", e)
                        traceback.print_exc()
                    await message.ack()
        except asyncio.CancelledError:
            break
        except Exception as e:
            print("Consumer reconnecting after error:", e)
            await asyncio.sleep(3)


async def save_result(result: dict):
    async with async_session() as session:
        log = await session.get(CompilationLog, uuid.UUID(result["task_id"]))
        if log:
            log.status = result["status"]
            log.logs = result["logs"]
            log.firmware_size_bytes = result["firmware_size_bytes"]
            await session.commit()
            print("Saved result", result["task_id"], "->", result["status"])
        else:
            print("No log for task", result["task_id"])
    await publish_compile_result(result["task_id"], {
        "type": "result",
        "task_id": result["task_id"],
        "status": result["status"],
        "logs": result["logs"],
        "firmware_size_bytes": result["firmware_size_bytes"],
        "firmware_hex": result.get("firmware_hex", ""),
    })
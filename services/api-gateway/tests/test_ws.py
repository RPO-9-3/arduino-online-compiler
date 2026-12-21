import asyncio
import json
import uuid
import websockets
import httpx

PASSWORD = "testpass123"


async def main():
    email = f"ws_test_{uuid.uuid4().hex[:8]}@example.com"

    async with httpx.AsyncClient(base_url="http://localhost:8000") as client:
        r = await client.post("/api/auth/register", json={
            "email": email, "password": PASSWORD,
        })
        print("Register:", r.status_code)

        r = await client.post("/api/auth/login", json={
            "email": email, "password": PASSWORD,
        })
        print("Login:", r.status_code)
        if r.status_code != 200:
            print("Login failed:", r.text)
            return
        token = r.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        r = await client.post("/api/projects/", json={
            "name": "WS Test Blink",
            "code": "void setup() {\n  pinMode(LED_BUILTIN, OUTPUT);\n}\nvoid loop() {\n  digitalWrite(LED_BUILTIN, HIGH);\n  delay(1000);\n  digitalWrite(LED_BUILTIN, LOW);\n  delay(1000);\n}",
            "board_type": "arduino:avr:uno",
        }, headers=headers)
        print("Project:", r.status_code)
        if r.status_code != 201:
            print("Project failed:", r.text)
            return
        project_id = r.json()["id"]

        r = await client.post(
            f"/api/compile/?project_id={project_id}",
            headers=headers,
        )
        print("Compile:", r.status_code, r.text)
        if r.status_code != 200:
            print("Compile failed:", r.text)
            return
        task_id = r.json()["task_id"]
        print("task_id:", task_id)

    url = f"ws://localhost:8000/ws/compile/{task_id}"
    async with websockets.connect(url) as ws:
        print("connected, waiting for result...")
        msg = await asyncio.wait_for(ws.recv(), timeout=30)
        data = json.loads(msg)
        print("STATUS:", data["status"])
        print("SIZE:", data["firmware_size_bytes"])
        print("LOGS:", data["logs"][:150])


if __name__ == "__main__":
    asyncio.run(main())
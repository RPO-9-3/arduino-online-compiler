from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from uuid import uuid4, UUID
from app.database import get_db
from app.models.user import User
from app.models.project import Project
from app.models.compilation_log import CompilationLog
from app.auth import get_current_user
from app.rabbitmq import publish_task

router = APIRouter(prefix="/api/compile", tags=["compile"])


@router.post("/")
async def compile_project(
    project_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project = await db.get(Project, project_id)
    if not project or project.user_id != user.id:
        raise HTTPException(status_code=404, detail="Project not found")

    task_id = uuid4()
    log = CompilationLog(id=task_id, project_id=project.id, status="pending")
    db.add(log)
    await db.flush()

    await publish_task({
        "task_id": str(task_id),
        "project_id": str(project.id),
        "code": project.code,
        "board_type": project.board_type,
    })

    return {"task_id": str(task_id), "status": "pending"}
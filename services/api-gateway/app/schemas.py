from pydantic import BaseModel, EmailStr
from datetime import datetime
from typing import Optional
import uuid


class UserCreate(BaseModel):
    email: EmailStr
    password: str


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class UserResponse(BaseModel):
    id: uuid.UUID
    email: str
    created_at: datetime

    class Config:
        from_attributes = True


class Token(BaseModel):
    access_token: str
    token_type: str


class ProjectCreate(BaseModel):
    name: str
    code: str = "// Write your Arduino code here"
    board_type: str = "arduino:avr:uno"


class ProjectUpdate(BaseModel):
    name: Optional[str] = None
    code: Optional[str] = None
    board_type: Optional[str] = None


class ProjectResponse(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID
    name: str
    code: str
    board_type: str
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True
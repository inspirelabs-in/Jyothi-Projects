import uuid
from datetime import datetime

from pydantic import BaseModel


class LeadCreate(BaseModel):
    name: str
    description: str | None = None


class LeadResponse(BaseModel):
    id: uuid.UUID
    name: str
    description: str | None
    status: str
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}

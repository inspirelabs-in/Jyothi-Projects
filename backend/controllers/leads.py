import uuid

from sqlalchemy import select

from backend.db import session
from backend.models import Lead
from backend.types.schemas import LeadCreate, LeadResponse


class LeadController:
    @staticmethod
    async def list() -> list[LeadResponse]:
        async with session() as s:
            result = await s.execute(select(Lead).order_by(Lead.created_at.desc()))
            leads = result.scalars().all()
            return [LeadResponse.model_validate(l) for l in leads]

    @staticmethod
    async def create(payload: LeadCreate) -> LeadResponse:
        async with session() as s:
            lead = Lead(
                id=uuid.uuid4(),
                name=payload.name,
                description=payload.description,
            )
            s.add(lead)
            await s.flush()
            return LeadResponse.model_validate(lead)

    @staticmethod
    async def get(lead_id: str) -> LeadResponse:
        async with session() as s:
            result = await s.execute(select(Lead).where(Lead.id == lead_id))
            lead = result.scalar_one_or_none()
            if not lead:
                raise ValueError("Lead not found")
            return LeadResponse.model_validate(lead)

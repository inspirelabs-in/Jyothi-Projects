from fastapi import APIRouter

from backend.controllers.leads import LeadController
from backend.types.schemas import LeadCreate, LeadResponse

router = APIRouter()


@router.get("/leads")
async def list_leads() -> list[LeadResponse]:
    return await LeadController.list()


@router.post("/leads")
async def create_lead(payload: LeadCreate) -> LeadResponse:
    return await LeadController.create(payload)


@router.get("/leads/{lead_id}")
async def get_lead(lead_id: str) -> LeadResponse:
    return await LeadController.get(lead_id)

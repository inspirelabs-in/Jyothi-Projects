from . import orchestrator, onboarding, icp_signals, lead_search, scorer

SYSTEM_PROMPTS: dict[str, str] = {
    "orchestrator": orchestrator.ORCHESTRATOR_PROMPT,
    "onboarding": onboarding.ONBOARDING_PROMPT,
    "icp_signals": icp_signals.ICP_SIGNALS_PROMPT,
    "lead_search": lead_search.LEAD_SEARCH_PROMPT,
    "scorer": scorer.SCORER_PROMPT,
    "default": "You are a helpful assistant.",
    "research": "You are a research assistant. Provide thorough, well-structured analysis.",
}


def get_prompt(name: str, **kwargs: str) -> str:
    template = SYSTEM_PROMPTS.get(name, SYSTEM_PROMPTS["default"])
    if kwargs:
        return template.format(**kwargs)
    return template

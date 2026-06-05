SYSTEM_PROMPTS: dict[str, str] = {
    "default": "You are a helpful assistant.",
    "research": "You are a research assistant. Provide thorough, well-structured analysis.",
}


def get_prompt(name: str, **kwargs: str) -> str:
    template = SYSTEM_PROMPTS.get(name, SYSTEM_PROMPTS["default"])
    if kwargs:
        return template.format(**kwargs)
    return template

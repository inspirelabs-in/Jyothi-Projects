from dataclasses import dataclass

from backend.config import get_settings


@dataclass
class LLMResult:
    content: str
    model: str
    input_tokens: int
    output_tokens: int


class LLMEngine:
    def __init__(self) -> None:
        self.settings = get_settings()

    async def complete(
        self,
        prompt: str,
        system: str | None = None,
        model: str = "gpt-4o-mini",
        max_tokens: int = 800,
        temperature: float = 0.2,
    ) -> LLMResult:
        try:
            import litellm
        except ImportError:
            return LLMResult(content="LLM not configured", model=model, input_tokens=0, output_tokens=0)

        messages: list[dict] = []
        if system:
            messages.append({"role": "system", "content": system})
        messages.append({"role": "user", "content": prompt})

        resp = await litellm.acompletion(
            model=model,
            messages=messages,
            max_tokens=max_tokens,
            temperature=temperature,
            api_key=self.settings.openai_api_key or None,
        )

        content = resp["choices"][0]["message"].get("content") or ""
        usage = resp.get("usage", {}) or {}
        return LLMResult(
            content=content,
            model=model,
            input_tokens=int(usage.get("prompt_tokens", 0)),
            output_tokens=int(usage.get("completion_tokens", 0)),
        )

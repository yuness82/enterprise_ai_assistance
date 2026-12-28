import unittest
from fastapi import HTTPException
import asyncio
import main as llm_main


class TestLlmServerNoFakeResponses(unittest.TestCase):
    def test_health_reports_not_configured_when_model_missing(self):
        orig_llm = llm_main._llm
        llm_main._llm = None
        try:
            res = llm_main.health()
            self.assertFalse(res["model_loaded"])
            self.assertIn(res["state"], ("MODEL_NOT_CONFIGURED", "MODEL_UNAVAILABLE"))
        finally:
            llm_main._llm = orig_llm

    def test_generate_raises_503_instead_of_fake_text_when_unloaded(self):
        orig_llm = llm_main._llm
        llm_main._llm = None
        try:
            req = llm_main.GenerateRequest(messages=[llm_main.ChatMessage(role="user", content="سلام")])
            with self.assertRaises(HTTPException) as ctx:
                asyncio.run(llm_main.generate(req))
            self.assertEqual(ctx.exception.status_code, 503)
            self.assertIn("correlation_id", ctx.exception.detail)
        finally:
            llm_main._llm = orig_llm


if __name__ == "__main__":
    unittest.main()

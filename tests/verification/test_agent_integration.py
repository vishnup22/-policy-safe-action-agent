import pytest
from sqlalchemy import Engine
from tests.agent.conftest import Shop, harness, last_tool_result, of_type

from psa.domain import EventType, SystemUnderTest
from psa.llm import Step
from psa.store import make_session_factory

pytestmark = pytest.mark.db


@pytest.mark.parametrize("system", list(SystemUnderTest))
def test_agents_return_real_verification_result(pg_engine: Engine, system: SystemUnderTest) -> None:
    shop = Shop(make_session_factory(pg_engine))
    order_id = shop.order()
    verify = Step(
        tool_calls=(
            (
                "verify_identity",
                {"order_id": order_id, "email": f"{shop.me}@example.com", "postal_code": "62701"},
            ),
        )
    )
    run = harness(shop, system, [verify, Step(text="Done.")], customer_id=None, verified=False)
    turn = run.runtime.handle_user_message(run.conversation_id, "Please verify my identity.")

    result = last_tool_result(turn.events)["result"]
    assert result["verified"] is True
    assert result["customer_id"] == shop.me
    (completed,) = of_type(turn.events, EventType.VERIFICATION_COMPLETED)
    assert completed.payload["order_id"] == order_id

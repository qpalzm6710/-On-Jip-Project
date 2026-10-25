"""Root test config: never load the developer's real .env (keys) into tests."""

import os

os.environ["ONJIP_ENV_FILE"] = ""
for _name in ("KMA_SERVICE_KEY", "AIRKOREA_SERVICE_KEY", "GGCLIMATE_API_KEY"):
    os.environ.pop(_name, None)

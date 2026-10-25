"""Demo scenario providers (design 19.3). WP4 implements.

Contract:
    get_scenario(s: DemoScenario) -> ScenarioDef
    DemoWeatherProvider(scenario).get_current(region, now) -> WeatherResult  (source="demo")
    DemoAirProvider(scenario).get_current(region, now) -> AirResult
ScenarioDef has: id, label, description, flags: DemoFlags, indoor_temp_c: float | None.
"""

# WP3 fixture provenance and decisions

These are synthetic fixtures based on the supplied station v1.2 and air v1.4
technical guide field tables/examples; they are NOT captured live responses.
No service key or request URL is included. JSON envelopes represent the documented
returnType=json option; exact live JSON structure remains to be verified.

- tm.json: getTMStdrCrdnt example (혜화동); nearby.json: getNearbyMsrstnList
  example (이천). They are independent document examples, not a geographical pair.
- station.json: getMsrstnList example with item containing PM10 and PM2.5.
- air_normal.json: concentration/grade examples from the response field table,
  dataTime from its example; null flags exercise the unflagged case.
- key_inactive.xml: public portal error envelope, code 30 from both code tables.
- Tests modify these document-based rows to cover duplicate names and failures.

Decisions for the master to record in DECISIONS.md:
1. ver=1.3 and pm10Grade1h/pm25Grade1h: use the 1-hour grades alongside the
   current concentrations, not the pm10Grade/pm25Grade 24-hour grades. Missing
   grades stay missing. Concentration unit is ㎍/㎥; grade unit is grade (1..4).
2. Normalize all administrative names by whitespace removal only; thus
   수원시장안구 == 수원시 장안구. No inferred aliases, suffix stripping, fuzzy
   matching, or fallback location. No match / multiple matches -> no_data with
   distinct messages. Read every result page before deciding uniqueness.
3. getTMStdrCrdnt supplies tmX/tmY. getNearbyMsrstnList omits ver to use the
   documented central-origin TM coordinates (not the road-address coordinates).
   No EPSG identifier is asserted; DB stores both coordinates and provenance.
4. Check getMsrstnList.item for both exact comma-separated PM10 and PM2.5 tokens;
   try the next nearest candidate when known not to provide both. Unknown or
   ambiguous metadata stops with no_data. Nonempty pm10Flag/pm25Flag makes
   present values/grades suspect, preserving the flag; missing values remain
   missing with the flag in note. Never impute or choose another station just
   because this hour's measurement is missing or flagged.
5. Cache successful station responses for 3600 monotonic seconds in one provider
   instance (including partial measurements), preserving timestamps. Errors are
   not cached; refresh failure returns missing + error without old values.
   One initial request + at most two retries for transient failures only.
6. now is used for mapping resolution metadata; actual response receipt time
   supplies fetched_at. dataTime is interpreted as KST and converted to UTC.

TODO / external waiting:
- No real key is available. Verify the live JSON envelope, PM tokens, null/empty
  flag behavior, and dataTime format (including any 24:00 representation).
- Unknown administrative aliases are rejected, not guessed; collect live
  mismatches before expanding normalization.
- No dedicated station operation/status field is documented in getMsrstnList;
  current observation state is checked using the documented PM flags.
- Mapping DB primary key is dong_code only despite mode column. A conflicting
  mode is rejected, never overwritten. Master may consider (dong_code, mode)
  if both modes need mappings in one DB; no contract change is required for
  the current live adapter + independent demo fixtures.
- Request coalescing/cache are per provider instance/event loop, not distributed.
- Raw result messages are not returned because an upstream may echo secrets;
  classified code and static diagnostic are retained. Code 34 is parse_error
  under the requested classification, not key_inactive.

## Validation (2026-10-26)

58 unit tests passed; ruff check and format checks passed on the four owned
Python files. No actual AirKorea network requests were made (respx mocks only).
The default .venv/Scripts/python.exe could not spawn its base interpreter
(permission denied). The alternate Python 3.12.13 runtime was installed only
under the writable temporary directory, using the existing .venv packages.
No project dependency/lockfile/venv configuration was changed.

Executed test command (PowerShell, repository root):

```powershell
$env:PYTHONPATH = 'C:/Users/bigch/Desktop/on-zip/.venv/Lib/site-packages'
$env:PYTHONDONTWRITEBYTECODE = '1'
& 'C:/Users/Public/Documents/ESTsoft/CreatorTemp/wp3-python/cpython-3.12.13-windows-x86_64-none/python.exe' -m pytest tests/unit/test_airkorea.py tests/unit/test_cache.py -q -p no:cacheprovider --basetemp=C:/Users/Public/Documents/ESTsoft/CreatorTemp/wp3-pytest-run3 --tb=short
```

For another run choose a fresh WP3 basetemp path, since pytest removes an
existing basetemp directory. The ordinary command works once the environment's
base interpreter is available:

```powershell
.venv/Scripts/python.exe -m pytest tests/unit/test_airkorea.py tests/unit/test_cache.py -q
.venv/Scripts/ruff.exe check --no-cache services/api/app/providers/airkorea.py services/api/app/providers/cache.py tests/unit/test_airkorea.py tests/unit/test_cache.py
.venv/Scripts/ruff.exe format --check --no-cache services/api/app/providers/airkorea.py services/api/app/providers/cache.py tests/unit/test_airkorea.py tests/unit/test_cache.py
```

Status: implementation and fixture verification complete; live integration
awaits an available/active real key. No actual key activation error is claimed.

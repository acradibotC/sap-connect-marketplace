# sap-unit-test-panel

Shows ABAP Unit results beside the chat, for Claude Code. Each time Claude runs the unit tests of a class through the `SAP` tool of the [sap-connect](../sap-connect) plugin, the pane shows the run:

- how many test methods ran, passed, failed and were not run, and why nothing ran when nothing did;
- the planned test cases of the class, when the project has a list for it (`.sap/unit-tests/<CLASS>.json`, written by the skill `sap-unit-test`): which case has a test, which passed, which failed, and where the case comes from in the design;
- for a failed test its message and the line; what changed since the run before;
- tests that no planned case names;
- earlier runs, and a button that asks Claude for the report as an Excel file in the project's format.

`/sap-unit` opens the pane.

> Not affiliated with, endorsed or sponsored by SAP SE. SAP and ABAP are trademarks or registered trademarks of SAP SE in Germany and other countries.

## What it reads and keeps

- It reads the answer of the tool call `SAP(action="test")` and the list file of the class in the project folder. It sends nothing anywhere and calls no SAP system itself.
- The last 20 runs are kept on this machine (class names, test names, results, failure messages). "Clear runs" forgets them.

## Limits

- A run made with `only_failures` names the failed tests only. A test is then shown as passed only when an earlier full run of the class had it; otherwise the pane says there is no detail.
- ATC runs are not shown.

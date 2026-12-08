*** Settings ***
Documentation     The real resident app loads, and its Lighthouse check (TC-51, TC-59).
...               Run: npm run build && robot --outputdir reports/e2e tests/e2e/app_smoke.robot
Resource          resident_app.resource
Suite Setup       Start E2E Server
Suite Teardown    Run Keywords    Close All Browsers    AND    Terminate All Processes
Test Setup        Open App
Test Teardown     Close All Browsers

*** Test Cases ***
TC-51 The real resident app loads, not the placeholder
    Wait Until Page Contains    Book certified Filipino technicians
    Title Should Be    Manong
    # The buttons rise in after a short entrance animation.
    Wait Until Element Is Visible    css:.f5start
    Wait Until Element Is Visible    css:.f5have
    Page Should Not Contain    Placeholder for U01
    Page Should Not Contain Element    css:nav[aria-label="Happy path"]

TC-59 Lighthouse scores on a phone-size screen
    Skip    Lighthouse is not a Robot library; it belongs in the CI e2e job (TC-18).

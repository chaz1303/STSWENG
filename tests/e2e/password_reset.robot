*** Settings ***
Documentation     Forgot and reset password from start to finish (TC-53).
...               Run: npm run build && robot --outputdir reports/e2e tests/e2e/password_reset.robot
Resource          resident_app.resource
Suite Setup       Start E2E Server
Suite Teardown    Run Keywords    Close All Browsers    AND    Terminate All Processes
Test Setup        Open App
Test Teardown     Close All Browsers

*** Test Cases ***
TC-53 Forgot and reset password from start to finish
    ${email}    ${mobile}=    Fresh Resident Signed In
    Log Out
    Go To    ${URL}/#/login
    Tap    xpath://button[normalize-space()="Forgot password?"]
    Wait Until Element Is Visible    css:[role=dialog] input
    Input Text    css:[role=dialog] input    ${email}
    Tap    xpath://button[normalize-space()="Send reset link"]
    Wait Until Page Contains    a reset link is on its way
    ${link}=    Execute Async Javascript    ${RESET_LINK_JS}
    Should Contain    ${link}    /#reset=
    Open Reset Link    ${link}
    Fill Reset Form    password
    Wait Until Page Contains Element    xpath://*[contains(@class,"f5err2") and contains(., "Use at least 8 characters")]
    Fill Reset Form    Brand#New9
    Wait Until Page Contains    Password changed. Log in with the new one.
    Log In As    ${email}    Brand#New9
    Wait Until Location Contains    \#/home
    # The same link a second time is refused.
    Log Out
    Open Reset Link    ${link}
    Fill Reset Form    Third#Pass3
    Wait Until Page Contains    This reset link has expired or was already used.

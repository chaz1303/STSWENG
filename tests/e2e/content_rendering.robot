*** Settings ***
Documentation     Unit notes and chat messages render as text, never as markup (TC-55).
...               Run: npm run build && robot --outputdir reports/e2e tests/e2e/content_rendering.robot
Resource          resident_app.resource
Suite Setup       Start E2E Server
Suite Teardown    Run Keywords    Close All Browsers    AND    Terminate All Processes
Test Setup        Open App
Test Teardown     Close All Browsers

*** Test Cases ***
TC-55 Unit notes and chat messages render as text, never as markup
    Fresh Resident Signed In
    Save Unit    notes=${XSS}
    ${id}=    Book Plumbing Now
    Aide Does    ${id}    /offers    POST
    Wait Until Page Contains    Accept Hal    timeout=20s
    Tap    css:[data-on="accept"]
    Tap    xpath://button[normalize-space()="Chat Manong"]
    Send Chat    ${XSS}
    Aide Does    ${id}    /messages    POST    body=<b id="pwn">Papunta na po</b>
    Wait Until Element Contains    css:.bubble.them    <b id="pwn">Papunta na po</b>    timeout=20s
    Element Should Contain    css:.bubble.me    ${XSS}
    Page Should Not Contain Element    id:pwn
    ${xss}=    Execute Javascript    return window.__xss === undefined;
    Should Be True    ${xss}    The page ran markup from a message or unit note

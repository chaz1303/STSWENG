*** Settings ***
Documentation     MCO4 automation test plan (Group 008): TC-07 to TC-09, the web client in src/client.
Library           SeleniumLibrary
Library           Process
Suite Setup       Start Preview Server
Suite Teardown    Run Keywords    Close All Browsers    AND    Terminate All Processes
Test Teardown     Close All Browsers

*** Variables ***
${URL}            http://localhost:4173
${BROWSER}        headlesschrome
${NAV}            css:nav[aria-label="Happy path"]
${NAV_ITEMS}      css:nav[aria-label="Happy path"] ol li

*** Test Cases ***
TC-07 Landing page shows the heading and ten steps
    Open App At    ${URL}/
    Wait Until Element Is Visible    css:h1
    Element Text Should Be    css:h1    Mang Juan
    Expect Ten Steps

TC-08 The register link shows the Register step
    Open App At    ${URL}/#/register
    Wait Until Element Is Visible    css:h2
    Element Text Should Be    css:h2    Register
    Page Should Contain    Placeholder for U01.
    Page Should Contain Link    Back to all steps

TC-09 An unrecognized hash falls back to the step list
    Open App At    ${URL}/#/doesnotexist
    Wait Until Element Is Visible    ${NAV}
    Expect Ten Steps
    Page Should Not Contain Element    css:h2

*** Keywords ***
Start Preview Server
    Start Process    npx vite preview --port 4173 --strictPort    shell=True
    Wait Until Keyword Succeeds    10x    1s    Open Browser    ${URL}    ${BROWSER}
    Close All Browsers

Open App At
    [Arguments]    ${address}
    Open Browser    ${address}    ${BROWSER}
    Set Window Size    390    844

Expect Ten Steps
    ${count}=    Get Element Count    ${NAV_ITEMS}
    Should Be Equal As Integers    ${count}    10

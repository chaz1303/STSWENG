*** Settings ***
Documentation     Sign-up, log out, Google sign-in and the login lockout (TC-52, TC-57, TC-58).
...               Run: npm run build && robot --outputdir reports/e2e tests/e2e/authentication.robot
Resource          resident_app.resource
Suite Setup       Start E2E Server
Suite Teardown    Run Keywords    Close All Browsers    AND    Terminate All Processes
Test Setup        Open App
Test Teardown     Close All Browsers

*** Test Cases ***
TC-52 Sign-up shows field errors, then creates the account
    ${email}    ${mobile}=    New Resident Details
    Sign Up As    Juan Dela Cruz    ${email}    0812 345 6789    Abc#123
    Wait Until Element Contains    css:.f5err2    Enter a mobile number like 0917 123 4567.
    Input Text    id:f5rm    ${mobile}
    Click Button    css:.f5next
    Wait Until Element Contains    css:.f5err2    Use at least 8 characters
    Input Password    id:f5rp    ${PASSWORD}
    Click Button    css:.f5next
    Wait Until Location Contains    \#/home
    Wait Until Page Contains    Welcome, Juan

TC-52 Log out ends the session and signed-out routes show the welcome screen
    ${email}    ${mobile}=    Fresh Resident Signed In
    Log Out
    ${token}=    Execute Javascript    return localStorage.getItem('mj_token');
    Should Be Equal    ${token}    ${None}
    Go To    ${URL}/#/bookings
    Wait Until Element Is Visible    css:.f5start
    Page Should Not Contain Element    css:[data-on="tab"][data-arg="active"]
    Log In As    ${email}    ${PASSWORD}
    Wait Until Location Contains    \#/home

TC-57 A failed Google sign-in comes back to the app with a message
    Go To    ${URL}/#google_error=failed
    Reload Page
    Wait Until Page Contains    Google sign-in didn't work. Try again, or use your email.

TC-57 With Google not set up, the Google button keeps the resident in the app
    Go To    ${URL}/#/login
    Tap    xpath://button[normalize-space()="Google"]
    Sleep    1s    # let any navigation happen
    ${location}=    Get Location
    Should Start With    ${location}    ${URL}/#
    Page Should Contain Element    id:f5mob

TC-58 Five wrong passwords lock the account with a clear message
    ${email}    ${mobile}=    Fresh Resident Signed In
    Log Out
    Go To    ${URL}/#/login
    Wait Until Element Is Visible    id:f5mob
    Input Text    id:f5mob    ${email}
    FOR    ${i}    IN RANGE    5
        Input Password    id:f5pw    Wrong#123
        Click Button    css:.f5login
        Wait Until Element Contains    css:.f5err2    Incorrect email or password
        Sleep    0.5s    # the same message each time, so give the answer time to land
    END
    Input Password    id:f5pw    ${PASSWORD}
    Click Button    css:.f5login
    Wait Until Element Contains    css:.f5err2    Too many attempts
    Location Should Contain    \#/login

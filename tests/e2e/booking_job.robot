*** Settings ***
Documentation     A full job from booking to rating, and cancelling a booking (TC-54, TC-56).
...               Run: npm run build && robot --outputdir reports/e2e tests/e2e/booking_job.robot
Resource          resident_app.resource
Suite Setup       Start E2E Server
Suite Teardown    Run Keywords    Close All Browsers    AND    Terminate All Processes
Test Setup        Open App
Test Teardown     Close All Browsers

*** Test Cases ***
TC-54 Full job: book with a photo, pick the Manong, follow progress, chat, pay and rate
    Fresh Resident Signed In
    Save Unit
    ${id}=    Book Plumbing Now    ${JPEG}
    Wait Until Keyword Succeeds    10x    0.5s    Booking Should Have Photos    ${id}    1
    Aide Does    ${id}    /offers    POST
    Wait Until Page Contains    Accept Hal    timeout=20s
    Tap    css:[data-on="accept"]
    Wait Until Page Contains    Manong is booked
    Aide Does    ${id}    /progress    PATCH    aide_status=on_the_way    eta_minutes=${12}
    Wait Until Page Contains    ~ 12 mins    timeout=20s
    Tap    xpath://button[normalize-space()="Chat Manong"]
    Send Chat    At the lobby
    Choose File    css:form.chatbar input[type=file]    ${JPEG}
    Wait Until Page Contains Element    css:.bubble.me img
    Aide Does    ${id}    /messages    POST    body=Papunta na po
    Wait Until Element Contains    css:.bubble.them    Papunta na po    timeout=20s
    Aide Does    ${id}    /progress    PATCH    aide_status=arrived
    Aide Does    ${id}    /status    PATCH    status=In Progress
    Aide Does    ${id}    /status    PATCH    status=Billing    report=Replaced the P-trap.
    Aide Does    ${id}    /charges    POST    label=P-trap    amount=${180}
    Go To    ${URL}/#/b/${id}
    Wait Until Page Contains    Total so far    timeout=20s
    Page Should Contain    ₱430
    Page Should Contain    Replaced the P-trap.
    Aide Does    ${id}    /status    PATCH    status=Completed
    Tap    css:[data-on="rate"][data-arg="5"]
    Tap    css:[data-on="submitReview"]
    Wait Until Page Contains    Job complete
    ${b}=    Execute Async Javascript    ${BOOKING_JS}    ARGUMENTS    ${id}    ${KEY}
    Should Be Equal As Integers    ${b}[rating]    5
    Go To    ${URL}/#/bookings
    Wait Until Page Contains    Nothing booked yet

TC-56 Cancel with a reason before the job starts
    Fresh Resident Signed In
    Save Unit
    ${id}=    Book Plumbing Now
    Tap    css:[data-on="askCancel"]
    Tap    css:[data-on="pickReason"][data-arg="Plans changed"]
    Tap    css:[data-on="cancelBooking"]
    Wait Until Page Contains    Booking cancelled. Nothing was charged.
    Page Should Contain    Plans changed
    ${b}=    Execute Async Javascript    ${BOOKING_JS}    ARGUMENTS    ${id}    ${KEY}
    Should Be Equal    ${b}[status]    Cancelled
    Should Be Equal    ${b}[cancel_reason]    Plans changed

TC-56 No cancel button once the Manong has arrived
    Fresh Resident Signed In
    Save Unit
    ${id}=    Book Plumbing Now
    Aide Does    ${id}    /offers    POST
    Wait Until Page Contains    Accept Hal    timeout=20s
    Tap    css:[data-on="accept"]
    Wait Until Page Contains    Manong is booked
    Aide Does    ${id}    /progress    PATCH    aide_status=arrived
    Reload Page
    Wait Until Page Contains    Hal Jordan
    Wait Until Keyword Succeeds    10x    2s    Page Should Not Contain Element    css:[data-on="askCancel"]

*** Settings ***
Documentation     Shared variables and keywords for the resident app suites (TC-51 to TC-59).
...               tests/helpers/e2e-server.js serves the real app (src/web) on the in-memory store, with a fake
...               mailer, fake photo storage and the mock aide API, so no real service is touched.
Library           SeleniumLibrary
Library           Process

*** Variables ***
${PORT}           4180
${URL}            http://localhost:${PORT}
${BROWSER}        headlesschrome
${KEY}            e2e-mock-aide-key
${PASSWORD}       Secret#123
${XSS}            <img src=x onerror="window.__xss=1">
# An 8x8 JPEG the browser can decode (the app re-encodes photos before upload).
${JPEG_B64}       /9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAIAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAH/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAwb/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCgBQD/2Q==
# Calls the mock aide API from the page (same origin, so the CSP allows it).
${AIDE_JS}        const [path, method, body, key, done] = arguments;
...               fetch('/api/mock-aide' + path, {method: method, headers: {'X-Mock-Aide-Key': key, 'Content-Type': 'application/json'},
...               body: body ? JSON.stringify(body) : undefined})
...               .then(r => r.json().catch(() => ({})).then(j => done({status: r.status, body: j})))
...               .catch(e => done({status: 0, body: String(e)}));
${BOOKING_JS}     const [id, key, done] = arguments;
...               fetch('/api/mock-aide/bookings', {headers: {'X-Mock-Aide-Key': key}})
...               .then(r => r.json()).then(j => done(j.bookings.find(b => b.id === id) || null));
${RESET_LINK_JS}  const done = arguments[arguments.length - 1];
...               fetch('/__e2e/last-reset-link').then(r => r.text()).then(done);

*** Keywords ***
Start E2E Server
    Start Process    node    tests/helpers/e2e-server.js    cwd=${CURDIR}/../..    env:E2E_PORT=${PORT}
    ...    alias=e2e-server    stdout=${OUTPUT DIR}/e2e-server.log    stderr=STDOUT
    Wait Until Keyword Succeeds    20x    1s    Server Answers
    ${path}=    Set Variable    ${OUTPUT DIR}${/}photo.jpg
    Evaluate    pathlib.Path(r'''${path}''').write_bytes(base64.b64decode('${JPEG_B64}'))    modules=pathlib,base64
    Set Suite Variable    ${JPEG}    ${path}
    Set Selenium Timeout    10s

Server Answers
    ${ok}=    Evaluate    urllib.request.urlopen('${URL}/api/health', timeout=2).status == 200    modules=urllib.request
    Should Be True    ${ok}

Open App
    Open Browser    ${URL}/    ${BROWSER}
    Set Window Size    390    844

Tap
    [Arguments]    ${locator}
    [Documentation]    Click once the element is there and nothing (an opening sheet, an animation) covers it.
    Wait Until Page Contains Element    ${locator}
    Wait Until Keyword Succeeds    10x    0.5s    Center And Click    ${locator}

Center And Click
    [Arguments]    ${locator}
    [Documentation]    On a short window a button can sit on screen but under the fixed header or footer,
    ...                and Selenium won't scroll it out. Scroll it to the middle of its list first.
    ${el}=    Get WebElement    ${locator}
    Execute Javascript    arguments[0].scrollIntoView({block: 'center'});    ARGUMENTS    ${el}
    Click Element    ${el}

New Resident Details
    ${n}=    Evaluate    random.randint(1000000, 9999999)    modules=random
    RETURN    e2e${n}@example.com    0917${n}

Sign Up As
    [Arguments]    ${name}    ${email}    ${mobile}    ${password}=${PASSWORD}
    Go To    ${URL}/#/signup
    Wait Until Element Is Visible    id:f5rn
    Input Text    id:f5rn    ${name}
    Input Text    id:f5re    ${email}
    Input Text    id:f5rm    ${mobile}
    Input Password    id:f5rp    ${password}
    Click Button    css:.f5next

Fresh Resident Signed In
    ${email}    ${mobile}=    New Resident Details
    Sign Up As    Juan Dela Cruz    ${email}    ${mobile}
    Wait Until Location Contains    \#/home
    RETURN    ${email}    ${mobile}

Log In As
    [Arguments]    ${email}    ${password}
    Go To    ${URL}/#/login
    Wait Until Element Is Visible    id:f5mob
    Input Text    id:f5mob    ${email}
    Input Password    id:f5pw    ${password}
    Click Button    css:.f5login

Log Out
    Tap    css:[data-on="goTab"][data-arg="account"]
    Tap    css:.f3-logout
    Wait Until Element Is Visible    css:.f5start

Open Reset Link
    [Arguments]    ${link}
    # The app reads #reset= when the page loads, so load it fresh.
    Go To    ${link}
    Reload Page
    Wait Until Element Is Visible    css:#resetForm

Fill Reset Form
    [Arguments]    ${password}
    Input Password    css:#resetForm input[data-bind="newPw"]    ${password}
    Input Password    css:#resetForm input[data-bind="newPw2"]    ${password}
    Click Button    css:#resetForm .btn.primary

Save Unit
    [Arguments]    ${notes}=Gate 2
    Tap    css:.f4loc2
    Wait Until Element Is Visible    css:[data-bind="unit.unit_number"]
    Input Text    css:[data-bind="unit.unit_number"]    12B
    Input Text    css:[data-bind="unit.tower"]    Tower 1
    Input Text    css:[data-bind="unit.notes"]    ${notes}
    Tap    xpath://button[normalize-space()="Save unit"]
    Wait Until Element Is Not Visible    css:[data-bind="unit.unit_number"]

Book Plumbing Now
    [Arguments]    ${photo}=${EMPTY}
    Go To    ${URL}/#/home
    Tap    css:[data-on="startBooking"][data-arg="plumbing"]
    Tap    css:[data-on="goTo"][data-arg="book/plumbing/details"]
    Wait Until Element Is Visible    css:[data-bind="draft.problem"]
    Input Text    css:[data-bind="draft.problem"]    Kitchen sink leaks
    IF    $photo
        Choose File    css:label[data-key="add-Upload"] input[type=file]    ${photo}
        Wait Until Page Contains Element    css:.ptile img
    END
    Tap    css:[data-on="toConfirm"]
    Tap    css:[data-on="submitBooking"]
    Wait Until Location Contains    \#/b/
    Wait Until Page Contains    Find Your Manong
    ${id}=    Execute Javascript    return location.hash.split('/')[2];
    RETURN    ${id}

Send Chat
    [Arguments]    ${text}
    Wait Until Element Is Visible    css:[data-bind="chat"]
    Input Text    css:[data-bind="chat"]    ${text}
    Press Keys    css:[data-bind="chat"]    ENTER
    Wait Until Element Contains    css:.bubble.me    ${text}

Mock Aide
    [Arguments]    ${path}    ${method}=GET    ${body}=${None}
    ${res}=    Execute Async Javascript    ${AIDE_JS}    ARGUMENTS    ${path}    ${method}    ${body}    ${KEY}
    RETURN    ${res}

Hire New Manong
    [Documentation]    A fresh "Hal Jordan" for this test, accredited at the condo, so jobs left booked by
    ...    earlier tests on the shared server can't clash with this one.
    ${condos}=    Mock Aide    /condos
    ${condo}=    Evaluate    [c['id'] for c in $condos['body']['condos'] if c['is_accredited']]
    ${categories}=    Create List    plumbing
    ${body}=    Create Dictionary    first_name=Hal    last_name=Jordan    categories=${categories}    condos=${condo}
    ${res}=    Mock Aide    /aides    POST    ${body}
    Should Be Equal As Integers    ${res}[status]    201    Could not add a Manong: ${res}
    Set Test Variable    ${AIDE}    ${res}[body][aide][id]

Aide Does
    [Arguments]    ${id}    ${path}    ${method}    &{fields}
    [Documentation]    This test's Manong acts on the booking through the mock aide API.
    ${aide}=    Get Variable Value    ${AIDE}
    IF    $aide is None
        Hire New Manong
    END
    ${body}=    Create Dictionary    aide_id=${AIDE}    &{fields}
    ${res}=    Mock Aide    /bookings/${id}${path}    ${method}    ${body}
    Should Be True    ${res}[status] < 300    Mock aide ${method} ${path} failed: ${res}
    RETURN    ${res}

Booking Should Have Photos
    [Arguments]    ${id}    ${count}
    ${b}=    Execute Async Javascript    ${BOOKING_JS}    ARGUMENTS    ${id}    ${KEY}
    Length Should Be    ${b}[attachments]    ${count}

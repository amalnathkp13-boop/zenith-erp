"""Exercise public webforms and their CSV export against disposable staging."""

import base64
import csv
import html
import io
import json
import os
import re
import secrets
import subprocess
import sys
import time
from http.cookiejar import CookieJar
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urljoin, urlsplit
from urllib.request import HTTPCookieProcessor, Request, build_opener, urlopen


BASE = "http://127.0.0.1:8080"
ORIGIN = "https://webform.example.test"
TENANT_A = "CITEST_ORG_A"
TENANT_B = "CITEST_ORG_B"
HEADERS = ["ID", "Form", "Name", "Email", "Phone", "Company", "Subject", "Message", "Date", "Read", "CRM Lead"]


def get_staging_sql(container):
    assert os.environ.get("GITHUB_ACTIONS") == "true", "This check requires the disposable GitHub staging stack"
    assert re.fullmatch(r"[a-f0-9]{64}", container), "Expected the staging database container ID"
    info = json.loads(subprocess.check_output(["docker", "inspect", container]))[0]
    pgdata = "/var/lib/postgresql/data"
    assert pgdata in (info["HostConfig"].get("Tmpfs") or {}) or any(
        mount["Type"] == "tmpfs" and mount["Destination"] == pgdata for mount in info["Mounts"]
    ), "Expected a RAM-backed disposable PostgreSQL container"

    def sql(statement):
        result = subprocess.run(
            ["docker", "exec", "-i", container, "psql", "-X", "-Atq", "-v", "ON_ERROR_STOP=1", "-U", "moqui", "-d", "moqui"],
            input=statement, check=True, text=True, stdout=subprocess.PIPE,
        )
        return result.stdout.strip()

    assert sql(f"select count(*) from organization where party_id in ('{TENANT_A}', '{TENANT_B}')") == "2"
    return sql


def public_request(base, status, fields=None, *, origin=ORIGIN, accept="application/json", json_body=False,
                   endpoint="/WebForm", proxy_error=False, request_timeout=20):
    headers = {"Accept": accept}
    if origin:
        headers["Origin"] = origin
    body = None
    if fields is not None:
        body = b"{}" if json_body else urlencode(fields).encode()
        headers["Content-Type"] = "application/json" if json_body else "application/x-www-form-urlencoded"
    request = Request(base + endpoint, data=body, headers=headers)
    try:
        response = urlopen(request, timeout=request_timeout)
    except HTTPError as error:
        response = error
    with response:
        assert response.status == status, f"Public WebForm returned {response.status}; expected {status}"
        if proxy_error:
            return
        if base != BASE:
            assert response.headers.get("Set-Cookie") is None, "Expected no session cookies from the public ingress"
            if status == 200:
                assert response.headers.get("Access-Control-Allow-Origin") == origin
                assert response.headers.get("Vary") == "Origin"
        assert response.headers.get("Cache-Control") == "no-store"
        assert response.headers.get_content_type() == accept
        text = response.read().decode()
        if accept == "application/json":
            result = json.loads(text)
            assert result["ok"] == (status == 200)
            assert set(result) == {"ok", "message"}
            return result["message"]
        assert text.lower().count("<!doctype html>") == 1
        assert "</html>" in text and "Thank you" in text
        return text


def validate_csv(session, url):
    with session.open(url, timeout=30) as response:
        assert response.headers.get_content_type() == "text/csv", f"Expected a CSV attachment from {url}"
        assert response.headers.get("Content-Disposition") == 'attachment; filename="ContactSubmissions.csv"'
        assert "no-store" in response.headers.get("Cache-Control", "")
        rows = list(csv.reader(io.StringIO(response.read().decode("utf-8-sig"))))
    assert rows and rows[0] == HEADERS
    assert all(len(row) == len(HEADERS) for row in rows)
    return [dict(zip(HEADERS, row)) for row in rows[1:]]


def purge_fixtures(sql, forms, sample_email, follow_up):
    form_a, form_b, form_full = forms
    form_ids = f"'{form_a}', '{form_b}', '{form_full}'"
    sites = f"'{form_a}', '{form_b}'"
    residue = sql(f"""
        begin;
        create temporary table webform_fixture_submissions on commit drop as
            select submission_id from web_contact_submission where form_id in ({form_ids});
        create temporary table webform_fixture_leads on commit drop as
            select lead_id from lead where email = '{sample_email}'
                and organization_party_id in ('{TENANT_A}', '{TENANT_B}')
                and source_detail in ('Webform: {form_a}', 'Webform: {form_b}');
        create temporary table webform_fixture_activities on commit drop as
            select activity_id from crm_activity where lead_id in (select lead_id from webform_fixture_leads)
                and subject = '{follow_up}';

        delete from activity_submission where activity_id in (select activity_id from webform_fixture_activities);
        delete from crm_activity where activity_id in (select activity_id from webform_fixture_activities);
        delete from crm_audit_event where record_type = 'Lead' and record_id in (select lead_id from webform_fixture_leads);
        delete from lead_touch where lead_id in (select lead_id from webform_fixture_leads);
        delete from lead_submission where lead_id in (select lead_id from webform_fixture_leads);
        delete from web_contact_submission where submission_id in (select submission_id from webform_fixture_submissions);
        delete from lead where lead_id in (select lead_id from webform_fixture_leads);
        delete from web_contact_form where form_id in ({form_ids});
        delete from web_site where site_id in ({sites});
        delete from crm_lead_follow_up_rule where organization_party_id = '{TENANT_A}' and task_subject = '{follow_up}';

        select (select count(*) from web_contact_submission where form_id in ({form_ids}))
            + (select count(*) from web_contact_form where form_id in ({form_ids}))
            + (select count(*) from web_site where site_id in ({sites}))
            + (select count(*) from lead where lead_id in (select lead_id from webform_fixture_leads))
            + (select count(*) from lead_touch where lead_id in (select lead_id from webform_fixture_leads))
            + (select count(*) from lead_submission where lead_id in (select lead_id from webform_fixture_leads))
            + (select count(*) from crm_audit_event where record_type = 'Lead' and record_id in (select lead_id from webform_fixture_leads))
            + (select count(*) from crm_activity where activity_id in (select activity_id from webform_fixture_activities))
            + (select count(*) from activity_submission where activity_id in (select activity_id from webform_fixture_activities))
            + (select count(*) from crm_lead_follow_up_rule where organization_party_id = '{TENANT_A}' and task_subject = '{follow_up}');
        commit;
    """)
    assert residue == "0", "Check left webform fixtures in the shared staging database"
    print("Public WebForm fixture cleanup verified before shared regressions", flush=True)


def verify_forms(sql, proxy, forms, keys, sample_email, follow_up):
    form_a, form_b, form_full = forms
    key_a, key_b, key_full = keys
    fields = {"formKey": key_a, "name": "- Hyphenated name", "email": sample_email,
              "company": "CI Company", "message": '- Reference, "quoted"\nSecond line'}
    thanks = public_request(proxy, 200, fields)
    assert public_request(proxy, 200, {**fields, "email": sample_email.upper()}) == thanks
    assert public_request(proxy, 200, {**fields, "name": "Honeypot", "hp_website": "filled"}) == thanks
    public_request(proxy, 404, {**fields, "formKey": "unregistered"})
    public_request(proxy, 404, {**fields, "formKey": secrets.token_urlsafe(32)})
    public_request(proxy, 403, fields, origin="https://other.example.test")
    public_request(proxy, 403, fields, origin=None)
    public_request(proxy, 400, {**fields, "name": "x" * 101})
    public_request(proxy, 413, {**fields, "message": "x" * 16384}, proxy_error=True)
    public_request(BASE, 413, {**fields, "message": "x" * 16384}, origin=None)
    public_request(proxy, 415, fields, json_body=True)
    public_request(proxy, 405)
    lead_id = sql(f"select lead_id from lead where email = '{sample_email}' and organization_party_id = '{TENANT_A}'"
                  " and score >= 25 and capture_method = 'Webform'")
    assert re.fullmatch(r"[A-Za-z0-9_-]+", lead_id), "Expected a single scored lead in the form's organization"
    assert sql(f"select count(*) from web_contact_submission where form_id = '{form_a}'"
               f" and organization_party_id = '{TENANT_A}' and lead_id = '{lead_id}'") == "2"
    assert sql(f"select count(*) from lead_touch where lead_id = '{lead_id}' and organization_party_id = '{TENANT_A}'") == "1"
    assert sql(f"select count(*) from crm_activity where lead_id = '{lead_id}' and subject = '{follow_up}'") == "1"
    assert sql(f"select count(*) from lead where email = '{sample_email}'") == "1"
    print("Public WebForm: valid submission, score, follow-up, duplicate touch and rejected requests passed", flush=True)

    public_request(proxy, 200, {**fields, "formKey": key_b, "name": "Tenant B only"}, accept="text/html")
    assert sql(f"select count(*) from web_contact_submission where email = '{sample_email}' and "
               f"form_id = '{form_b}' and organization_party_id = '{TENANT_B}' and lead_id <> '{lead_id}'") == "1"
    for _ in range(3):
        public_request(proxy, 200, fields)
    public_request(proxy, 429, fields)
    assert sql(f"select count(*) from web_contact_submission where form_id = '{form_a}'") == "5"
    sql(f"""
        insert into web_contact_submission (submission_id, form_id, organization_party_id, name, email, submitted_date, is_read)
        select '{form_full}' || i, '{form_full}', '{TENANT_A}', 'CI quota fixture', 'quota@example.test',
               now() - i * interval '1 second', 'N'
        from generate_series(1, 100) i;
    """)
    public_request(proxy, 429, {**fields, "formKey": key_full})
    assert sql(f"select count(*) from web_contact_submission where form_id = '{form_full}'") == "100"
    print("Public WebForm: per-IP and per-form limits passed", flush=True)

    cookies = CookieJar()
    session = build_opener(HTTPCookieProcessor(cookies))
    # Existing CI fixtures install this tenant administrator's password before this check.
    auth = base64.b64encode(b"citest.a:moqui").decode()
    session.open(Request(BASE + "/apps/zenith", headers={"Authorization": "Basic " + auth}), timeout=30).close()
    assert any(cookie.name == "JSESSIONID" for cookie in cookies), "Expected an authenticated staging session"
    failures = []
    for surface in ("apps", "qapps"):
        route = BASE + f"/{surface}/zenith/website/ContactForms"
        view = route + (".qvt" if surface == "qapps" else "")
        query = urlencode({"email": sample_email, "email_op": "equals"})
        with session.open(view + "?" + query, timeout=30) as response:
            raw_markup = response.read().decode()
            final_path = urlsplit(response.url).path
        markup = html.unescape(raw_markup)
        checks = {
            "contact forms view": final_path == urlsplit(view).path and "Contact Forms" in markup,
            "own tenant form": form_a in markup,
            "foreign tenant form excluded": form_b not in markup,
            "escaped embed snippet": "Embed Code" in markup and "&lt;form" in raw_markup and "/WebForm?formKey=" in markup,
            "CSV control shown": "Export CSV" in markup,
        }
        links = re.findall(r'href="([^"]*exportSubmissions[^"]*)"', markup)
        link = next((href for href in links if parse_qs(urlsplit(href).query).get("email") == [sample_email]), "")
        checks["CSV link retains the active filter"] = bool(link)
        print(f"/{surface} view at {final_path}: {checks}", flush=True)
        try:
            filtered = validate_csv(session, urljoin(route, link) if link else route + "/exportSubmissions?" + query)
            checks["filtered CSV excludes other tenants"] = len(filtered) == 5 and all(
                row["Form"] == form_a and row["Email"] == sample_email for row in filtered
            )
            checks["CSV preserves literal multiline text"] = bool(filtered) and all(
                row["Name"] == "'" + fields["name"] and row["Message"] == "'" + fields["message"]
                and row["Company"] == fields["company"] for row in filtered
            )
            options = urlencode({"email": "quota@example.test", "email_op": "equals", "orderByField": "submittedDate",
                                 "pageIndex": 1, "pageSize": 5})
            exported = validate_csv(session, route + "/exportSubmissions?" + options)
            checks["CSV is sorted and unpaged"] = [row["ID"] for row in exported] == [
                form_full + str(i) for i in range(100, 0, -1)
            ]
        except (AssertionError, HTTPError) as error:
            failures.append(f"/{surface} CSV: {error}")
        failures.extend(f"/{surface}: {label}" for label, passed in checks.items() if not passed)
        print(f"/{surface} checks: {checks}", flush=True)
    assert not failures, "\n".join(failures)


def wait_for_public_proxy(base, timeout=10):
    """Wait for the disposable listener; preserve the existing strict 404 check."""
    deadline = time.monotonic() + timeout
    last_error = None
    while True:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError("Disposable webform proxy did not become ready") from last_error
        try:
            public_request(base, 404, endpoint="/WebForm/", proxy_error=True,
                           request_timeout=min(1, remaining))
            return
        except (ConnectionError, TimeoutError, URLError) as error:
            last_error = error
            time.sleep(min(0.1, max(0, deadline - time.monotonic())))


def main():
    sql = get_staging_sql(sys.argv[1])
    proxy = f"http://127.0.0.1:{int(sys.argv[2])}"
    wait_for_public_proxy(proxy)
    public_request(BASE, 401, endpoint="/apps/zenith", proxy_error=True)
    prefix = "CITEST_WF_" + secrets.token_hex(4)
    keys = tuple(secrets.token_urlsafe(32) for _ in range(3))
    key_a, key_b, key_full = keys
    forms = tuple(prefix + suffix for suffix in ("A", "B", "F"))
    form_a, form_b, form_full = forms
    sample_email = prefix.lower() + "@example.test"
    follow_up = prefix + " Follow-up"
    assert sql(f"select count(*) from crm_lead_follow_up_rule where organization_party_id = '{TENANT_A}'") == "0"
    sql(f"""
        begin;
        insert into web_site (site_id, site_name, organization_party_id, is_active) values
            ('{form_a}', 'CI Webform A', '{TENANT_A}', 'Y'), ('{form_b}', 'CI Webform B', '{TENANT_B}', 'Y');
        insert into web_contact_form (form_id, site_id, form_name, organization_party_id, public_key, allowed_origin, create_lead_in_crm, is_active)
            values ('{form_a}', '{form_a}', '{form_a}', '{TENANT_A}', '{key_a}', '{ORIGIN}', 'Y', 'Y'),
                   ('{form_b}', '{form_b}', '{form_b}', '{TENANT_B}', '{key_b}', '{ORIGIN}', 'Y', 'Y'),
                   ('{form_full}', '{form_a}', '{form_full}', '{TENANT_A}', '{key_full}', '{ORIGIN}', 'N', 'Y');
        insert into crm_lead_follow_up_rule (organization_party_id, task_subject, days_until_due, is_active)
            values ('{TENANT_A}', '{follow_up}', 1, 'Y');
        commit;
    """)
    try:
        verify_forms(sql, proxy, forms, keys, sample_email, follow_up)
    finally:
        purge_fixtures(sql, forms, sample_email, follow_up)


if __name__ == "__main__":
    main()

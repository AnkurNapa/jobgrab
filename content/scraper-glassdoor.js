// scraper-glassdoor.js - Glassdoor job extraction. Glassdoor embeds
// JobPosting JSON-LD on most job-listing pages, which is the primary path
// since Glassdoor's visible DOM classnames rotate frequently and much of the
// page sits behind a login/paywall overlay that this scraper doesn't try to
// defeat -- it only reads what's already rendered.

(function () {
  const L = window.__jobGrabLib || {};
  const clean = L.clean || ((s) => (s || "").trim());

  // Job-listing URLs carry a numeric id, e.g. .../job-listing/...-JV_...
  // or a `jl` query param on some locales; fall back to the JD_KEY path segment.
  // On a search page (e.g. /Job/index.htm, /Job/<location>-<query>-jobs-SRCH_...htm)
  // clicking a card opens a detail pane WITHOUT necessarily updating the URL,
  // so as a last resort scan inline <script> JSON (Glassdoor's React app embeds
  // the open listing's id in its initial state) for a jobListingId-shaped field.
  function jobKey() {
    let u; try { u = new URL(location.href); } catch (_) { return null; }
    const jl = u.searchParams.get("jl");
    if (jl) return jl;
    // The open job's title carries its id: <h1 id="jd-job-title-1010341633569">.
    const jd = document.querySelector("h1[id^='jd-job-title-']");
    const jm0 = jd && jd.id.match(/(\d{5,})$/);
    if (jm0) return jm0[1];
    const m = location.pathname.match(/-JV_(?:[A-Za-z0-9]+_)?KO0?,\d+_KE\d+,\d+_(\d+)\.htm/) || location.pathname.match(/jobListingId=(\d+)/);
    if (m) return m[1];
    for (const s of document.querySelectorAll("script:not([src])")) {
      const t = s.textContent;
      if (!t || t.length > 2_000_000) continue; // skip huge unrelated bundles
      const jm = t.match(/"jobListingId"\s*:\s*"?(\d{5,})"?/) || t.match(/"listingId"\s*:\s*"?(\d{5,})"?/);
      if (jm) return jm[1];
    }
    return null;
  }
  // Any /Job/ page (search results OR a dedicated listing) counts as "on a
  // job context" -- if nothing is actually selected, scrape() below returns
  // null and the save panel asks for a title/company instead of silently
  // capturing nothing, so this errs toward showing the button rather than
  // hiding it on pages where a job legitimately is open.
  function onJobPage() {
    return /\/job-listing\//i.test(location.pathname) || /\/Job\//i.test(location.pathname) ||
      !!jobKey() || !!(L.fromJsonLd && L.fromJsonLd());
  }

  function scrape() {
    const ld = L.fromJsonLd ? L.fromJsonLd() : null;
    const id = jobKey();

    // Read inside the open job's pane: on a search page the bare h1 is the
    // result count and the list cards carry their own company and salary.
    const titleEl = document.querySelector("h1[id^='jd-job-title']");
    let pane = titleEl;
    while (pane && !pane.querySelector("[class*='JobDetails_jobDescription']")) pane = pane.parentElement;
    pane = pane || document;
    const title = clean(titleEl && titleEl.textContent) || clean(ld && ld.title) ||
      (L.pick && !/\/Job\//.test(location.pathname) && L.pick(["h1"])) || "";
    const companyEl = pane.querySelector("a[href*='/Overview/']") || pane.querySelector("[class*='EmployerProfile'] a");
    const company = clean(ld && ld.hiringOrganization && ld.hiringOrganization.name) ||
      (L.pick && L.pick(["h4", "[class*='EmployerProfile_employerName']"], pane)) ||
      clean(companyEl && companyEl.textContent).replace(/\d(\.\d)?$/, "");
    const companyUrl = companyEl && companyEl.href ? companyEl.href.split("?")[0] : (ld && ld.hiringOrganization && ld.hiringOrganization.sameAs) || "";

    const jobLocation = (L.pick && L.pick(["[data-test='location']"], pane)) || (L.ldLocation && L.ldLocation(ld)) || "";
    const salary = (L.salaryFromLd && L.salaryFromLd(ld)) ||
      (L.pick && L.pick(["[class*='SalaryEstimate_salaryRange']", "[data-test='detailSalary']"], pane)) || "";
    const employmentType = clean(ld && ld.employmentType).replace(/_/g, "-").toLowerCase().replace(/^\w/, (m) => m.toUpperCase());

    const descEl = pane.querySelector("[class*='JobDetails_jobDescription'], #JobDescriptionContainer");
    const descriptionHtml = descEl ? descEl.innerHTML : clean(ld && ld.description);

    const postedAt = (L.toDate && L.toDate(ld && ld.datePosted)) || "";
    const deadline = (L.toDate && L.toDate(ld && ld.validThrough)) || "";

    if (!title && !company) return null;

    return {
      source: "glassdoor",
      externalId: id,
      title, company, companyUrl,
      location: jobLocation,
      workplaceType: /remote|telecommute/i.test(jobLocation + " " + clean(ld && ld.jobLocationType)) ? "Remote" : "",
      employmentType,
      applicants: "",
      salary,
      // On a search page link the job itself, not the results page.
      url: ((id && Array.from(document.querySelectorAll("a[href*='/job-listing/']")).find((x) => x.href.includes("jl=" + id))) || {}).href ||
        (/\/job-listing\//.test(location.pathname) && id ? `${location.origin}${location.pathname}?jl=${id}` : location.href.split("?")[0]),
      applyUrl: "",
      postedText: "",
      postedAt, posted: postedAt,
      deadline,
      contactName: "", contactLinkedIn: "", contactTitle: "",
      descriptionHtml,
      scrapedFrom: location.href,
    };
  }

  window.__jobGrabSource = "glassdoor";
  window.__jobGrabCurrentId = jobKey;
  window.__jobGrabOnJobPage = onJobPage;
  window.__jobGrabScrape = function () {
    try { return scrape(); } catch (e) {
      try { console.warn("[JobGrab] glassdoor scrape error", e); } catch (_) {}
      return null;
    }
  };
})();

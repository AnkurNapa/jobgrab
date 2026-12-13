// scraper-indeed.js - Indeed job extraction. JSON-LD JobPosting first (Indeed
// embeds it for SEO on most locales), DOM selectors as fallback. Indeed's job
// id is the "jk" query param (or "vjk" for the inline panel on a search page).

(function () {
  const L = window.__jobGrabLib || {};
  const clean = L.clean || ((s) => (s || "").trim());

  function jobKey() {
    let u; try { u = new URL(location.href); } catch (_) { return null; }
    return u.searchParams.get("vjk") || u.searchParams.get("jk") || null;
  }
  function onJobPage() { return /\/viewjob\b/.test(location.pathname) || !!jobKey(); }

  function scrape() {
    const ld = L.fromJsonLd ? L.fromJsonLd() : null;
    const id = jobKey();

    // 2026 layout: the job header holds an h5 with data-testid="vj-job-title",
    // a /cmp/ company link and plain lines for rating, location and job type.
    // On a search page the bare h1 is the search headline, so it is not used.
    const titleEl = document.querySelector("[data-testid='vj-job-title'], h1.jobsearch-JobInfoHeader-title, h1[data-testid='jobsearch-JobInfoHeader-title']");
    let header = titleEl;
    while (header && !header.querySelector("a[href*='/cmp/']")) header = header.parentElement;
    const lines = header
      ? Array.from(header.querySelectorAll("div, span")).filter((e) => !e.children.length).map((e) => clean(e.textContent)).filter(Boolean)
      : [];
    const typeRe = /^(full-?time|part-?time|contract|temporary|internship|freelance|permanent|fresher)/i;

    const title = clean(titleEl && titleEl.textContent) || clean(ld && ld.title);

    const companyEl = (header && header.querySelector("a[href*='/cmp/']")) || document.querySelector(
      "[data-testid='inlineHeader-companyName'] a, [data-testid='inlineHeader-companyName'], .jobsearch-CompanyInfoContainer a"
    );
    const company = clean(companyEl && companyEl.textContent) || clean(ld && ld.hiringOrganization && ld.hiringOrganization.name);
    const companyUrl = companyEl && companyEl.href ? companyEl.href.split("?")[0] : (ld && ld.hiringOrganization && ld.hiringOrganization.sameAs) || "";

    const jobLocation =
      lines.find((t) => t !== title && t !== company && /[a-z]/i.test(t) && !typeRe.test(t) && !/apply|review|rating|^new$/i.test(t) && t.length < 80) ||
      (L.pick && L.pick(["[data-testid='inlineHeader-companyLocation']", "[data-testid='job-location']"])) ||
      (L.ldLocation && L.ldLocation(ld)) || "";

    const salary =
      // The open job's pay sits in its "Job details" summary; a loose
      // [class*='salary'] match picks up other jobs and salary links.
      Array.from(document.querySelectorAll("[data-testid='structured-job-summary'] *"))
        .filter((e) => !e.children.length).map((e) => clean(e.textContent))
        .find((t) => /[$€£₹]|\d.*\b(a|an|per) (year|month|hour|week|day)\b/i.test(t) && !/not provided/i.test(t)) ||
      (L.pick && L.pick(["#salaryInfoAndJobType .css-1oc7tea", "[data-testid='attribute_snippet_compensation']"])) ||
      (L.salaryFromLd && L.salaryFromLd(ld)) || "";

    const employmentType =
      lines.find((t) => typeRe.test(t)) ||
      (L.pick && L.pick(["[data-testid='attribute_snippet_testid']"])) || clean(ld && ld.employmentType) || "";

    const descEl = document.querySelector("#jobDescriptionText, .jobsearch-jobDescriptionText, [data-testid='viewjob-job-content']");
    const descriptionHtml = descEl ? descEl.innerHTML : clean(ld && ld.description);

    const postedAt = (L.toDate && L.toDate(ld && ld.datePosted)) || "";
    const deadline = (L.toDate && L.toDate(ld && ld.validThrough)) || "";

    if (!title && !company) return null;

    return {
      source: "indeed",
      externalId: id,
      title, company, companyUrl,
      location: jobLocation,
      workplaceType: /remote/i.test(jobLocation) ? "Remote" : "",
      employmentType,
      applicants: "",
      salary,
      url: id ? `${location.origin}/viewjob?jk=${id}` : location.href,
      applyUrl: "",
      postedText: "",
      postedAt, posted: postedAt,
      deadline,
      contactName: "", contactLinkedIn: "", contactTitle: "",
      descriptionHtml,
      scrapedFrom: location.href,
    };
  }

  window.__jobGrabSource = "indeed";
  window.__jobGrabCurrentId = jobKey;
  window.__jobGrabOnJobPage = onJobPage;
  window.__jobGrabScrape = function () {
    try { return scrape(); } catch (e) {
      try { console.warn("[JobGrab] indeed scrape error", e); } catch (_) {}
      return null;
    }
  };
})();

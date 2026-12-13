// scraper-naukri.js - Naukri.com job extraction. Naukri's DOM classnames are
// hashed/rotated more aggressively than LinkedIn's or Indeed's and it does not
// reliably embed JobPosting JSON-LD, so this leans harder on generic
// heading/URL structure and a broad "short text near the title" scan for
// salary/experience/location chips, mirroring the LinkedIn scraper's "pills"
// approach without depending on any specific class name.

(function () {
  const L = window.__jobGrabLib || {};
  const clean = L.clean || ((s) => (s || "").trim());

  // Job ids sit as trailing digits on a /job-listings-...-<id> URL.
  function jobKey() {
    const m = location.pathname.match(/-(\d{6,})(?:[/?#]|$)/);
    return m ? m[1] : null;
  }
  function onJobPage() { return /\/job-listings-/.test(location.pathname) || !!jobKey(); }

  // Short, plausible chips (salary/experience/location) near the header --
  // Naukri renders these as a row of small spans/divs with no stable class.
  function nearbyChips(root) {
    if (!root) return [];
    const scope = root.closest("header, section, div[class]") || root.parentElement || document.body;
    return Array.from(scope.querySelectorAll("span, div, li"))
      .map((n) => clean(n.textContent))
      .filter((t) => t && t.length < 60);
  }

  function scrape() {
    const ld = L.fromJsonLd ? L.fromJsonLd() : null;
    const id = jobKey();

    const titleEl = document.querySelector("h1");
    const title = clean(titleEl && titleEl.textContent) || clean(ld && ld.title);

    // #job_header holds the title, a company link, rating spans, chips and
    // "Posted:", "Openings:" and "Applicants:" labels each followed by a span.
    const header = document.getElementById("job_header") || (titleEl && titleEl.parentElement);
    const ldCompany = clean(ld && ld.hiringOrganization && ld.hiringOrganization.name);
    const headerLinks = header ? Array.from(header.querySelectorAll("a[href]")) : [];
    const companyEl = headerLinks.find((a) => ldCompany && clean(a.textContent) === ldCompany) ||
      headerLinks.find((a) => clean(a.textContent) && !/jobs-in-|\/jobs\b/.test(a.href)) ||
      document.querySelector("h1 + div a");
    const company = ldCompany || clean(companyEl && companyEl.textContent) ||
      (L.pick && L.pick(["a.comp-name", "[class*='comp-name']", "[class*='companyName']"]));
    const labelled = (name) => {
      const lab = header && Array.from(header.querySelectorAll("label")).find((l) => new RegExp("^" + name, "i").test(clean(l.textContent)));
      return clean(lab && lab.nextElementSibling && lab.nextElementSibling.textContent);
    };
    const companyUrl = companyEl && companyEl.href ? companyEl.href.split("?")[0] : (ld && ld.hiringOrganization && ld.hiringOrganization.sameAs) || "";

    const chips = header ? Array.from(header.querySelectorAll("span, a")).map((n) => clean(n.textContent)).filter((t) => t && t.length < 60) : nearbyChips(titleEl);
    const jobLocation =
      (header && clean(Array.from(header.querySelectorAll("a[href*='jobs-in-']")).map((a) => clean(a.textContent)).join(", "))) ||
      chips.find((t) => /,\s*[A-Za-z .]+$/.test(t) && t.length < 40 && !/\d/.test(t)) ||
      (L.ldLocation && L.ldLocation(ld));
    const salary = chips.find((t) => /\b(lpa|lakhs?|lacs?|crores?|p\.?a\.?)(\b|$)|₹|per annum/i.test(t) && /\d/.test(t)) || (L.salaryFromLd && L.salaryFromLd(ld)) || "";
    const experience = chips.find((t) => /\byears?\b/i.test(t) && /\d/.test(t)) || "";

    const descEl = document.querySelector("[class*='job-desc'], [class*='JobDescription'], .styles_JDC__dang-inner-html__h0K4t");
    const descriptionHtml = descEl ? descEl.innerHTML : clean(ld && ld.description);

    const postedAt = (L.toDate && L.toDate(ld && ld.datePosted)) || "";

    if (!title && !company) return null;

    return {
      source: "naukri",
      externalId: id,
      title, company, companyUrl,
      location: jobLocation || "",
      workplaceType: chips.find((t) => /^(remote|hybrid|work from office|on-?site)$/i.test(t)) || (/remote/i.test(jobLocation || "") ? "Remote" : ""),
      employmentType: clean(ld && ld.employmentType).replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (m) => m.toUpperCase()),
      applicants: [labelled("applicants") && `${labelled("applicants")} applicants`, experience && `Experience: ${experience}`].filter(Boolean).join(" · "),
      salary,
      url: location.href.split("?")[0],
      applyUrl: "",
      postedText: labelled("posted"),
      postedAt, posted: postedAt,
      deadline: "",
      contactName: "", contactLinkedIn: "", contactTitle: "",
      descriptionHtml,
      scrapedFrom: location.href,
    };
  }

  window.__jobGrabSource = "naukri";
  window.__jobGrabCurrentId = jobKey;
  window.__jobGrabOnJobPage = onJobPage;
  window.__jobGrabScrape = function () {
    try { return scrape(); } catch (e) {
      try { console.warn("[JobGrab] naukri scrape error", e); } catch (_) {}
      return null;
    }
  };
})();

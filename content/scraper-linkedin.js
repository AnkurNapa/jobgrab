// scraper-linkedin.js - LinkedIn job extraction with layered fallbacks.
// Exposes window.__jobGrabScrape() returning a JobPosting-shaped object or null,
// plus the three site-agnostic hooks inject.js drives across every job board:
// __jobGrabSource (fixed string), __jobGrabCurrentId() (job id on this page,
// or null), __jobGrabOnJobPage() (is this URL a viewable job posting).
// Every selector is expected to break eventually, so we try several strategies
// in priority order and never throw.

(function () {
  const clean = (window.__jobGrabLib && window.__jobGrabLib.clean) || ((s) => (s == null ? "" : String(s)).replace(/\s+/g, " ").trim());

  function getJobId() {
    let u;
    try { u = new URL(location.href); } catch (_) { return null; }
    const p = u.searchParams.get("currentJobId");
    if (p && /^\d+$/.test(p)) return p;
    const m = location.pathname.match(/\/jobs\/view\/(\d+)/);
    if (m) return m[1];
    // Scope the DOM fallback to the open job's own detail pane. An unscoped
    // document-wide query returns the first DOM match, which on a search or
    // collections panel is a card in the results list -- not whichever job
    // is actually open -- so every save would silently collapse onto that
    // one list item's id instead of the job you meant to capture.
    const detailRoot = document.querySelector(
      "#job-details, .job-details-jobs-unified-top-card__container, .jobs-details__main-content"
    ) || document.querySelector(
      ".job-details-jobs-unified-top-card__job-title, .jobs-unified-top-card__job-title"
    );
    const scope = (detailRoot && detailRoot.closest("[data-job-id], [data-entity-urn*='jobPosting']")) || detailRoot;
    if (scope && scope.getAttribute) {
      const raw = scope.getAttribute("data-job-id") || scope.getAttribute("data-entity-urn") || "";
      const mm = raw.match(/(\d{6,})/);
      if (mm) return mm[1];
    }
    // Last resort: the canonical /jobs/view/<id> link inside the detail pane.
    const link = (detailRoot || document).querySelector("a[href*='/jobs/view/']");
    if (link) {
      const lm = link.href.match(/\/jobs\/view\/(\d+)/);
      if (lm) return lm[1];
    }
    return null;
  }

  function fromJsonLd() {
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const data = JSON.parse(s.textContent);
        const nodes = Array.isArray(data) ? data : [data];
        for (const n of nodes) if (n && n["@type"] === "JobPosting") return n;
      } catch (_) {}
    }
    return null;
  }

  function pick(selectors, root = document) {
    for (const sel of selectors) {
      const el = root.querySelector(sel);
      if (el && clean(el.textContent)) return clean(el.textContent);
    }
    return "";
  }
  function pickAttr(selectors, attr, root = document) {
    for (const sel of selectors) {
      const el = root.querySelector(sel);
      if (el && el.getAttribute(attr)) return el.getAttribute(attr);
    }
    return "";
  }

  // Normalize a date to YYYY-MM-DD, or "" if unparseable.
  function toDate(v) {
    if (!v) return "";
    const d = new Date(v);
    if (isNaN(d.getTime())) return "";
    return d.toISOString().slice(0, 10);
  }

  // Insight pills carry workplace type, employment type, applicants, sometimes salary.
  function insights() {
    const nodes = document.querySelectorAll(
      ".job-details-jobs-unified-top-card__job-insight, .job-details-preferences-and-skills__pill, .jobs-unified-top-card__job-insight"
    );
    return Array.from(nodes).map((n) => clean(n.textContent)).filter(Boolean);
  }

  // The "Meet the hiring team" card: contact name + profile link.
  function contact() {
    const card = document.querySelector(
      ".hirer-card__hirer-information, .job-details-people-who-can-help__section, .jobs-poster__container"
    );
    let name = "", url = "", title = "";
    const link = (card || document).querySelector(
      ".hirer-card__hirer-information a[href*='/in/'], a.app-aware-link[href*='/in/']"
    );
    if (link) {
      url = link.href.split("?")[0];
      name = clean(link.textContent);
    }
    if (card) {
      title = pick([".hirer-card__hirer-job-title", ".jobs-poster__headline"], card);
    }
    return { name, url, title };
  }

  // The 2026 /jobs/view/ layout ships hashed class names, no <h1> and no
  // JSON-LD, so every selector above misses. Read it from what is still
  // stable: the tab title ("<title> | <company> | LinkedIn"), the company
  // link, the "Location · posted · applicants" line, the "About the job"
  // heading and the data-testid on its text box.
  // Since December 2026 the same top card shows on /jobs/view/ and on the new
  // /jobs/search-results/ page: company link, title as a /jobs/view/<id> link,
  // the location in its own <p>, then status lines and pills. On search pages
  // the tab title is only the search text, so the title link is the anchor.
  // The open job's pane: the lazy column around its "About the job" heading.
  // Scoping to it keeps result cards in the list out of every lookup.
  function detailRoot() {
    const about = Array.from(document.querySelectorAll("h2")).find((h) => /^about the job$/i.test(clean(h.textContent)));
    return (about && about.closest("[data-testid='lazy-column']")) || document.querySelector("main") || document;
  }

  function topCard(root) {
    const id = getJobId();
    // Start from a link to this job (the title on search pages, a pill such as
    // "Hybrid" on view pages) and climb to the card holding the company link.
    const links = Array.from(root.querySelectorAll(id ? `a[href*='/jobs/view/${id}']` : "a[href*='/jobs/view/']"));
    // Other links to the same job ("I'm interested") sit lower down, so climb
    // from each one and keep the smallest card.
    const cardOf = (el) => { while (el && !el.querySelector("a[href*='/company/']")) el = el.parentElement; return el; };
    // Easy Apply cards have no job link, so also climb from the first company
    // link until the box holds two more lines (title and location).
    const ownLines = (el) => Array.from(el.querySelectorAll("p")).filter((p) => !p.closest("a[href*='/company/']")).length;
    let fromCompany = root.querySelector("a[href*='/company/']");
    while (fromCompany && ownLines(fromCompany) < 2) fromCompany = fromCompany.parentElement;
    const card = links.map(cardOf).concat(fromCompany).filter(Boolean)
      .sort((x, y) => x.getElementsByTagName("*").length - y.getElementsByTagName("*").length)[0];
    if (!card) return null;
    const company = Array.from(card.querySelectorAll("a[href*='/company/']"))
      .map((a) => clean(a.textContent)).find(Boolean) || "";
    // Lines in reading order, minus the company name: title first, then location.
    const lines = Array.from(card.querySelectorAll("p"))
      .filter((p) => !p.closest("a[href*='/company/']"))
      .map((p) => clean(p.textContent))
      .filter((t) => t && t !== company);
    const title = lines[0] || "";
    const status = /applicant|promoted|responses|reviewing|\bago\b|apply|hirer|viewed|actively|followers/i;
    const location = lines.slice(1).find((t) => t.length < 120 && !status.test(t) && !/ · /.test(t)) || "";
    return { card, title, company, location };
  }

  function fromNewLayout() {
    const main = detailRoot();
    const tc = topCard(main);
    const parts = document.title.replace(/^\(\d+\)\s*/, "").split(" | ");
    const onJob = parts.length >= 3 && /linkedin/i.test(parts[parts.length - 1]);
    const companyLink = (tc && tc.card.querySelector("a[href*='/company/']")) || main.querySelector("a[href*='/company/']");
    const metaEl = Array.from(main.querySelectorAll("p"))
      .find((e) => / · /.test(e.textContent) && /\b(ago|applicants?|clicked apply)\b/i.test(e.textContent) && e.textContent.length < 250);
    const heading = Array.from(main.querySelectorAll("h2"))
      .find((h) => /^about the job$/i.test(clean(h.textContent)));
    let section = heading;
    while (section && !section.querySelector("[data-testid='expandable-text-box']")) section = section.parentElement;
    const apply = Array.from(main.querySelectorAll("a[href]")).find((a) => /^apply$/i.test(clean(a.textContent)));
    let applyUrl = apply ? apply.href : "";
    try { applyUrl = new URL(applyUrl).searchParams.get("url") || applyUrl; } catch (_) {} // unwrap /safety/go/?url=
    const pills = Array.from(main.querySelectorAll("a, span, button"))
      .map((e) => clean(e.textContent))
      .filter((t) => t.length < 40 && /^(remote|hybrid|on-?site|full-?time|part-?time|contract|temporary|internship|freelance)$/i.test(t));
    return {
      title: (tc && tc.title) || (onJob ? parts.slice(0, -2).join(" | ") : ""),
      company: (tc && tc.company) || (onJob ? parts[parts.length - 2] : clean(companyLink && companyLink.textContent)),
      location: tc ? tc.location : "",
      companyUrl: companyLink ? companyLink.href.split("?")[0] : "",
      meta: clean(metaEl && metaEl.textContent),
      descEl: section ? section.querySelector("[data-testid='expandable-text-box']") : null,
      applyUrl,
      pills,
      root: main,
    };
  }

  function scrape() {
    const pageUrl = window.location.href;
    const jobId = getJobId();
    const ld = fromJsonLd();
    const nl = fromNewLayout();
    const pills = insights().concat(nl.pills);

    const title =
      pick([
        ".job-details-jobs-unified-top-card__job-title",
        ".job-details-jobs-unified-top-card__job-title h1",
        ".jobs-unified-top-card__job-title",
        ".top-card-layout__title",
      ]) || clean(ld && ld.title) || nl.title;

    const companyEl = document.querySelector(
      ".job-details-jobs-unified-top-card__company-name a, .jobs-unified-top-card__company-name a, .topcard__org-name-link"
    );
    const company =
      pick([
        ".job-details-jobs-unified-top-card__company-name a",
        ".job-details-jobs-unified-top-card__company-name",
        ".jobs-unified-top-card__company-name a",
        ".topcard__org-name-link",
        ".top-card-layout__second-subline a",
      ]) || clean(ld && ld.hiringOrganization && ld.hiringOrganization.name) || nl.company;
    const companyUrl = companyEl ? companyEl.href.split("?")[0] : (ld && ld.hiringOrganization && ld.hiringOrganization.sameAs) || nl.companyUrl;

    const oldMeta = pick([
      ".job-details-jobs-unified-top-card__primary-description-container",
      ".job-details-jobs-unified-top-card__tertiary-description-container",
      ".jobs-unified-top-card__primary-description",
      ".topcard__flavor-row",
    ]);
    const jobLocation =
      clean(ld && ld.jobLocation && ld.jobLocation.address && ld.jobLocation.address.addressLocality) ||
      (oldMeta ? clean(oldMeta.split("·")[0]) : nl.location || clean(nl.meta.split("·")[0]));

    const workplaceType =
      pills.find((p) => /\b(remote|hybrid|on-?site)\b/i.test(p)) || "";
    const employmentType =
      pills.find((p) => /\b(full-?time|part-?time|contract|temporary|internship|freelance)\b/i.test(p)) ||
      clean(ld && ld.employmentType) || "";
    const applicants = pills.find((p) => /\d.*applicant/i.test(p)) ||
      clean((nl.meta.split("·").find((x) => /\d.*(applicant|clicked apply)/i.test(x))) || "");

    let salary =
      pick([
        ".jobs-details__salary-main-rail-card",
        ".job-details-jobs-unified-top-card__job-insight span",
        "[class*='salary']",
      ]);
    if (!/\$|€|£|₹|\d[.,]\d/.test(salary)) {
      salary = pills.find((p) => /\$|€|£|₹|\/yr|\/hr|per year|per hour|k\b/i.test(p)) || "";
    }
    if (!salary && ld && ld.baseSalary && ld.baseSalary.value) {
      const v = ld.baseSalary.value;
      salary = `${v.minValue || ""}-${v.maxValue || ""} ${ld.baseSalary.currency || ""}`.trim();
    }

    const postedText = pick([
      ".jobs-unified-top-card__posted-date",
      ".job-details-jobs-unified-top-card__primary-description-container .tvm__text",
    ]) || pick(["time"], nl.root) || clean(nl.meta.split("·").find((x) => /\bago\b|posted/i.test(x)) || "");
    const postedAt = toDate(ld && ld.datePosted) || pickAttr(["time"], "datetime", nl.root);
    const deadline = toDate(ld && ld.validThrough); // LinkedIn rarely shows a UI deadline

    // External apply link when present (Easy Apply has no href we can read).
    const applyUrl = pickAttr(
      ["a.jobs-apply-button[href]", ".jobs-apply-button--top-card a[href]", "a[data-tracking-control-name*='apply']"],
      "href"
    );

    const descEl = document.querySelector(
      "#job-details, .jobs-description__content, .jobs-description-content__text, .show-more-less-html__markup"
    );
    const descriptionHtml = descEl ? descEl.innerHTML : nl.descEl ? nl.descEl.innerHTML : clean(ld && ld.description);

    const c = contact();

    if (!title && !company) return null;

    return {
      source: "linkedin",
      externalId: jobId,
      title,
      company,
      companyUrl,
      location: jobLocation,
      workplaceType,
      employmentType,
      applicants,
      salary: /\$|€|£|₹|\d[.,]\d|k\b/i.test(salary) ? salary : "",
      url: jobId ? `https://www.linkedin.com/jobs/view/${jobId}/` : pageUrl,
      applyUrl: applyUrl || nl.applyUrl,
      postedText,
      postedAt,
      posted: postedAt, // editable Posted date field in the tracker
      deadline,
      contactName: c.name,
      contactLinkedIn: c.url,
      contactTitle: c.title,
      descriptionHtml,
      scrapedFrom: pageUrl,
    };
  }

  window.__jobGrabSource = "linkedin";
  window.__jobGrabCurrentId = function () {
    let u; try { u = new URL(location.href); } catch (_) { return null; }
    return u.searchParams.get("currentJobId") || (location.pathname.match(/\/jobs\/view\/(\d+)/) || [])[1] || getJobId();
  };
  window.__jobGrabOnJobPage = function () {
    return /\/jobs\//.test(location.pathname) || !!window.__jobGrabCurrentId();
  };
  window.__jobGrabScrape = function () {
    try { return scrape(); } catch (e) {
      try { console.warn("[JobGrab] scrape error", e); } catch (_) {}
      return null;
    }
  };
})();

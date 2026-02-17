// OC Batch 8 AI Screening Tool - Client-side with Gemini 3 Flash
import { GoogleGenAI } from "https://cdn.jsdelivr.net/npm/@google/genai@latest/+esm";

// ---- State ----
let applicantsData = [];
let applicantsMap = {};
let ai = null;

// ---- Initialize ----
async function init() {
    // Check for API key
    const apiKey = getApiKey();
    if (apiKey) {
        ai = new GoogleGenAI({ apiKey });
    }

    // Load applicant data
    try {
        const res = await fetch("data/applicants.json");
        applicantsData = await res.json();
        applicantsMap = {};
        applicantsData.forEach(a => { applicantsMap[a.id] = a; });
        const statusEl = document.getElementById("data-status");
        if (statusEl) statusEl.textContent = `${applicantsData.length.toLocaleString()} applicants loaded`;
    } catch (e) {
        const statusEl = document.getElementById("data-status");
        if (statusEl) statusEl.textContent = "Failed to load data";
    }

    // Set up event listeners
    const searchInput = document.getElementById("applicant-search");
    if (searchInput) {
        searchInput.addEventListener("keydown", e => {
            if (e.key === "Enter") screenApplicant();
        });
        searchInput.addEventListener("input", debounce(function () {
            const q = this.value.trim();
            if (q.length >= 1) fetchSuggestions(q);
            else hideSuggestions();
        }, 250));
    }

    // Close suggestions on outside click
    document.addEventListener("click", e => {
        if (!e.target.closest(".search-container")) hideSuggestions();
    });

    // Check if API key is needed
    if (!apiKey && document.getElementById("api-key-modal")) {
        show("api-key-modal");
    }
}

// ---- API Key Management ----
function getApiKey() {
    // Try config.js global, then sessionStorage
    if (typeof CONFIG !== "undefined" && CONFIG.GOOGLE_API_KEY &&
        CONFIG.GOOGLE_API_KEY !== "YOUR_GOOGLE_API_KEY_HERE") {
        return CONFIG.GOOGLE_API_KEY;
    }
    return sessionStorage.getItem("gemini_api_key");
}

function getModel() {
    if (typeof CONFIG !== "undefined" && CONFIG.GEMINI_MODEL) {
        return CONFIG.GEMINI_MODEL;
    }
    return "gemini-3-flash-preview";
}

// Expose saveApiKey to global scope for onclick handler
window.saveApiKey = function () {
    const input = document.getElementById("api-key-input");
    const key = input.value.trim();
    if (!key) return;
    sessionStorage.setItem("gemini_api_key", key);
    ai = new GoogleGenAI({ apiKey: key });
    hide("api-key-modal");
};

// ---- Search & Suggestions ----
function debounce(fn, delay) {
    let timer;
    return function (...args) {
        clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), delay);
    };
}

function fetchSuggestions(query) {
    const container = document.getElementById("search-suggestions");
    if (!container) return;

    let matches = [];
    const qNum = parseInt(query);

    if (!isNaN(qNum)) {
        matches = applicantsData.filter(a => String(a.id).includes(query)).slice(0, 8);
    } else {
        const qLower = query.toLowerCase();
        matches = applicantsData.filter(a =>
            a.fullName && a.fullName.toLowerCase().includes(qLower)
        ).slice(0, 8);
    }

    if (matches.length === 0) {
        hideSuggestions();
        return;
    }

    container.innerHTML = matches.map(a =>
        `<div class="suggestion-item" data-id="${a.id}">
            <span class="suggestion-id">#${a.id}</span>
            <span class="suggestion-name">${a.fullName || "N/A"}</span>
        </div>`
    ).join("");

    container.querySelectorAll(".suggestion-item").forEach(el => {
        el.addEventListener("click", () => selectApplicant(el.dataset.id));
    });

    container.classList.remove("hidden");
}

function hideSuggestions() {
    const c = document.getElementById("search-suggestions");
    if (c) c.classList.add("hidden");
}

function selectApplicant(id) {
    document.getElementById("applicant-search").value = id;
    hideSuggestions();
    screenApplicant();
}

// ---- Screening ----
window.screenApplicant = async function () {
    const input = document.getElementById("applicant-search");
    const query = input.value.trim();
    if (!query) return;

    // Resolve applicant
    let applicant = null;
    const qNum = parseInt(query);
    if (!isNaN(qNum) && applicantsMap[qNum]) {
        applicant = applicantsMap[qNum];
    } else {
        // Try name search
        applicant = applicantsData.find(a =>
            a.fullName && a.fullName.toLowerCase().includes(query.toLowerCase())
        );
    }

    hide("results-section");
    hide("error-state");
    hide("applicant-info");
    hideSuggestions();

    if (!applicant) {
        showError("Not Found", "No applicant found with that ID or name. IDs range from 7 to 1944.");
        return;
    }

    // Check API key
    if (!ai) {
        const key = getApiKey();
        if (!key) {
            show("api-key-modal");
            return;
        }
        ai = new GoogleGenAI({ apiKey: key });
    }

    displayApplicantInfo(applicant);
    show("loading-state");

    try {
        const prompt = buildScreeningPrompt(applicant);
        const response = await ai.models.generateContent({
            model: getModel(),
            contents: prompt,
        });

        hide("loading-state");

        let text = response.text.trim();
        // Clean markdown code fences
        if (text.startsWith("```")) text = text.split("\n", 2)[1] ? text.substring(text.indexOf("\n") + 1) : text;
        if (text.endsWith("```")) text = text.substring(0, text.lastIndexOf("```"));
        text = text.trim();

        const review = JSON.parse(text);
        displayResults(review);
    } catch (e) {
        hide("loading-state");
        showError("Screening Failed", e.message || "Failed to get AI response");
    }
};

function buildScreeningPrompt(a) {
    return `You are an expert startup screening analyst for Orange Corners Sudan,
a flagship incubation program run by 249Startups in partnership with the Kingdom of the Netherlands.

Orange Corners Sudan is a 6-month incubation program targeting aspiring Sudanese entrepreneurs
aged 18-35. It provides workshops, soft skills training, mentorship, and access to grants up to
€5,000 through the Orange Corners Innovation Fund (OCIF), with growth funding up to €50,000
for graduates. The program focuses on building an "entrepreneurial mindset" and supporting
startups that address local challenges aligned with the SDGs.

This is Batch 8, accepting applications from across Sudan (including safe states like
Al Qadarif, Kassala, Red Sea, and Port Sudan) during the ongoing civil conflict.

Please review the following applicant and provide a comprehensive AI screening assessment.

--- APPLICANT DATA ---
Applicant ID: ${a.id}
Full Name: ${a.fullName || "N/A"}
Gender: ${a.gender || "N/A"}
Age Range: ${a.age || "N/A"}
Country: ${a.country || "N/A"}
State: ${a.state || "N/A"}
City: ${a.city || a.otherCity || "N/A"}
Role: ${a.role || "N/A"}
Business Status: ${a.businessStatus || "N/A"}

About Themselves:
${a.aboutYourself || "N/A"}

Business Description:
${a.businessDescription || "N/A"}

Product/Service:
${a.productService || "N/A"}

Revenue Model:
${a.revenueModel || "N/A"}

Growth Vision:
${a.growthVision || "N/A"}

Sector Fit (self-assessed): ${a.sectorFit || "N/A"}
Subsectors: ${a.subsectors || "N/A"}
Sector Fit Description:
${a.sectorFitDescription || "N/A"}

Has Team: ${a.hasTeam || "N/A"}
Team Description:
${a.teamDescription || "N/A"}

Social Impact:
${a.socialImpact || "N/A"}
--- END APPLICANT DATA ---

Provide your assessment in the following JSON format (respond ONLY with valid JSON, no markdown):
{
    "overall_score": <number 1-100>,
    "recommendation": "<STRONG ACCEPT | ACCEPT | BORDERLINE | REJECT>",
    "summary": "<2-3 sentence executive summary in English>",
    "criteria": {
        "business_viability": { "score": <1-10>, "assessment": "<brief assessment>" },
        "innovation_potential": { "score": <1-10>, "assessment": "<brief assessment>" },
        "founder_capability": { "score": <1-10>, "assessment": "<brief assessment>" },
        "market_fit": { "score": <1-10>, "assessment": "<brief assessment>" },
        "social_impact": { "score": <1-10>, "assessment": "<brief assessment>" },
        "revenue_model": { "score": <1-10>, "assessment": "<brief assessment>" },
        "growth_potential": { "score": <1-10>, "assessment": "<brief assessment>" },
        "team_strength": { "score": <1-10>, "assessment": "<brief assessment>" }
    },
    "strengths": ["<strength 1>", "<strength 2>"],
    "concerns": ["<concern 1>", "<concern 2>"],
    "questions_for_interview": ["<question 1>", "<question 2>", "<question 3>"]
}`;
}

// ---- Display Functions ----
function displayApplicantInfo(info) {
    document.getElementById("applicant-name").textContent = info.fullName || "N/A";
    document.getElementById("applicant-id-tag").textContent = `ID: ${info.id}`;

    const genderTag = document.getElementById("applicant-gender-tag");
    genderTag.textContent = capitalize(info.gender);
    genderTag.className = `tag tag-${info.gender}`;

    document.getElementById("applicant-age-tag").textContent = info.age || "N/A";
    document.getElementById("applicant-state-tag").textContent = info.state || "N/A";
    document.getElementById("applicant-role-tag").textContent = capitalize(info.role);

    const statusTag = document.getElementById("applicant-status-tag");
    statusTag.textContent = info.businessStatus === "operating" ? "Operating" : "Not Yet Operating";
    statusTag.className = `tag tag-${info.businessStatus === "operating" ? "operating" : "notoperating"}`;

    show("applicant-info");
}

function displayResults(review) {
    const score = review.overall_score;
    document.getElementById("overall-score").textContent = score;

    // Score ring animation
    const ring = document.getElementById("score-ring");
    const circumference = 2 * Math.PI * 54;
    ring.style.strokeDasharray = circumference;
    ring.style.strokeDashoffset = circumference - (score / 100) * circumference;

    const circle = document.getElementById("overall-score-circle");
    circle.className = "score-circle";
    if (score >= 75) circle.classList.add("score-high");
    else if (score >= 50) circle.classList.add("score-medium");
    else circle.classList.add("score-low");

    // Recommendation badge
    const badge = document.getElementById("recommendation-badge");
    badge.textContent = review.recommendation;
    badge.className = "recommendation-badge";
    const rec = review.recommendation.toLowerCase().replace(" ", "-");
    if (rec.includes("strong")) badge.classList.add("rec-strong-accept");
    else if (rec.includes("accept")) badge.classList.add("rec-accept");
    else if (rec.includes("borderline")) badge.classList.add("rec-borderline");
    else badge.classList.add("rec-reject");

    document.getElementById("summary-text").textContent = review.summary;

    // Criteria
    const criteriaLabels = {
        business_viability: "Business Viability",
        innovation_potential: "Innovation Potential",
        founder_capability: "Founder Capability",
        market_fit: "Market Fit",
        social_impact: "Social Impact",
        revenue_model: "Revenue Model",
        growth_potential: "Growth Potential",
        team_strength: "Team Strength"
    };
    const criteriaIcons = {
        business_viability: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>',
        innovation_potential: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9.663 17h4.674M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 1 1 7.072 0l-.548.547A3.374 3.374 0 0 0 12 18.469c-.84 0-1.643.322-2.244.895l-.244.244"/></svg>',
        founder_capability: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
        market_fit: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>',
        social_impact: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
        revenue_model: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>',
        growth_potential: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>',
        team_strength: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>'
    };

    const grid = document.getElementById("criteria-grid");
    grid.innerHTML = "";
    for (const [key, label] of Object.entries(criteriaLabels)) {
        const c = review.criteria[key];
        if (!c) continue;
        const cls = c.score >= 7 ? "criteria-high" : c.score >= 5 ? "criteria-medium" : "criteria-low";
        grid.innerHTML += `
            <div class="criteria-card ${cls}">
                <div class="criteria-header">
                    <div class="criteria-icon">${criteriaIcons[key] || ""}</div>
                    <div class="criteria-score">${c.score}<span>/10</span></div>
                </div>
                <h4>${label}</h4>
                <p>${c.assessment}</p>
            </div>`;
    }

    document.getElementById("strengths-list").innerHTML =
        (review.strengths || []).map(s => `<li>${s}</li>`).join("");
    document.getElementById("concerns-list").innerHTML =
        (review.concerns || []).map(c => `<li>${c}</li>`).join("");
    document.getElementById("questions-list").innerHTML =
        (review.questions_for_interview || []).map(q => `<li>${q}</li>`).join("");

    show("results-section");
}

// ---- Helpers ----
function showError(title, message) {
    document.getElementById("error-title").textContent = title;
    document.getElementById("error-message").textContent = message;
    show("error-state");
}

function show(id) { document.getElementById(id)?.classList.remove("hidden"); }
function hide(id) { document.getElementById(id)?.classList.add("hidden"); }
function capitalize(str) { return str ? str.charAt(0).toUpperCase() + str.slice(1) : "N/A"; }

// ---- Start ----
init();

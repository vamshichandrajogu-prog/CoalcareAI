// Fallback legacy system if no API key is provided
const categoryRules = [
  ['Safety', ['safety', 'barrier', 'gas', 'leak', 'fire', 'accident', 'hazard', 'collapse', 'helmet', 'ventilation', 'blast']],
  ['Environment', ['dust', 'water', 'pollution', 'smoke', 'waste', 'noise', 'tree', 'contamination', 'air quality']],
  ['Worker Welfare', ['welfare', 'salary', 'wage', 'toilet', 'drinking water', 'medical', 'health', 'shift', 'canteen']],
  ['Infrastructure', ['road', 'light', 'lighting', 'bridge', 'machine', 'equipment', 'drain', 'electricity', 'building']]
];
const criticalWords = ['gas leakage', 'gas leak', 'fire', 'explosion', 'collapse', 'trapped', 'fatal', 'injury', 'electrocution'];
const highWords = ['damaged', 'hazard', 'unsafe', 'leak', 'accident', 'urgent', 'danger', 'broken', 'smoke'];

function fallbackAnalyze(text = '') {
  const value = text.toLowerCase();
  const match = categoryRules.map(([category, words]) => ({ category, hits: words.filter(word => value.includes(word)) }))
    .sort((a, b) => b.hits.length - a.hits.length)[0];
  const category = match?.hits.length ? match.category : 'Infrastructure';
  let priority = 'Medium';
  let reason = 'Medium priority because the issue needs review and action.';
  const critical = criticalWords.find(word => value.includes(word));
  const high = highWords.find(word => value.includes(word));
  if (critical) { priority = 'Critical'; reason = `Critical priority because "${critical}" indicates an immediate threat to life or mine safety.`; }
  else if (high || category === 'Safety') { priority = 'High'; reason = `High priority because the complaint describes a potential ${category.toLowerCase()} hazard${high ? ` ("${high}")` : ''}.`; }
  return { category, priority, explanation: `[Fallback System] ${reason}`, confidence: match?.hits.length ? 'High' : 'Medium' };
}

async function analyzeComplaint(text = '') {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return fallbackAnalyze(text);
  }

  try {
    const { GoogleGenerativeAI } = require('@google/generative-ai');
    const genAI = new GoogleGenerativeAI(apiKey);
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

    const prompt = `
    You are an expert AI for a Coal Mine Governance System.
    Analyze the following worker complaint and return a JSON object with strictly these keys:
    - "category": Must be exactly one of: "Safety", "Environment", "Worker Welfare", "Infrastructure".
    - "priority": Must be exactly one of: "Critical", "High", "Medium", "Low". (Critical is for immediate life/mine threats, High is for severe hazards, Medium is for general issues, Low is for minor requests).
    - "explanation": A concise, one-sentence explanation of why you chose this category and priority.
    - "confidence": "High", "Medium", or "Low".

    Complaint text: "${text}"

    JSON output only, no markdown formatting.
    `;

    const result = await model.generateContent(prompt, { timeout: 10000 });
    const response = await result.response;
    let responseText = response.text().trim();
    
    // Strip markdown formatting if the model accidentally included it
    if (responseText.startsWith('\`\`\`json')) {
      responseText = responseText.replace(/^\`\`\`json\n/, '').replace(/\n\`\`\`$/, '');
    } else if (responseText.startsWith('\`\`\`')) {
      responseText = responseText.replace(/^\`\`\`\n/, '').replace(/\n\`\`\`$/, '');
    }

    const aiResult = JSON.parse(responseText);
    
    // Ensure the AI returned valid enum values, otherwise fallback
    const validCategories = ["Safety", "Environment", "Worker Welfare", "Infrastructure"];
    const validPriorities = ["Critical", "High", "Medium", "Low"];
    
    if (typeof aiResult.explanation !== 'string' || !aiResult.explanation.trim() || !validCategories.includes(aiResult.category) || !validPriorities.includes(aiResult.priority)) {
        throw new Error("AI returned invalid category or priority");
    }

    return {
        category: aiResult.category,
        priority: aiResult.priority,
        explanation: aiResult.explanation,
        confidence: aiResult.confidence
    };
  } catch (error) {
    console.warn("Gemini unavailable. Using local classification.");
    return fallbackAnalyze(text);
  }
}

module.exports = { analyzeComplaint };

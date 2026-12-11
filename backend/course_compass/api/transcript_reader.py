"""
Local Transcript & CV Reader using Ollama + FastAPI
Focused on extracting data useful for course recommendation.

Run with:
    uvicorn course_compass.api.transcript_reader:app --reload
"""

import io
import json
import re
from typing import Optional

import ollama
import pdfplumber
from fastapi import FastAPI, File, UploadFile, HTTPException
from fastapi.responses import HTMLResponse
from pydantic import BaseModel

app = FastAPI(title="Transcript & CV Reader", version="1.2")

MODEL = "llama3.1:8b"  # change if needed


class ExtractionResult(BaseModel):
    document_type: str
    raw_text_preview: str
    extracted: dict


def extract_text_from_pdf(file_bytes: bytes) -> str:
    text_parts = []
    with pdfplumber.open(io.BytesIO(file_bytes)) as pdf:
        for page in pdf.pages:
            page_text = page.extract_text()
            if page_text:
                text_parts.append(page_text)
    return "\n".join(text_parts).strip()


def detect_doc_type(text: str) -> str:
    """Simple heuristic to guess if the document is a CV or a transcript."""
    text_lower = text.lower()
    cv_keywords = [
        "professional summary", "work experience", "skills",
        "linkedin", "github", "curriculum vitae", "resume"
    ]
    transcript_keywords = [
        "transcript", "grade", "credits", "gpa",
        "semester", "course code", "ects"
    ]

    cv_score = sum(1 for kw in cv_keywords if kw in text_lower)
    tr_score = sum(1 for kw in transcript_keywords if kw in text_lower)

    return "cv" if cv_score >= tr_score else "transcript"


def build_prompt(text: str, doc_type: str) -> str:
    return f"""You are extracting information from a {doc_type} for a course recommendation system.
Return ONLY valid JSON (no markdown, no explanations).

Extract only the following fields. Use empty lists when information is missing.

{{
  "skills": [],
  "interests": [],
  "work_positions": [
    {{
      "position": null,
      "description": null
    }}
  ],
  "taken_courses": [
    {{
      "name": null,
      "code": null,
      "grade": null,
      "credits": null
    }}
  ],
  "education": [
    {{
      "degree": null,
      "university": null,
      "period": null
    }}
  ]
}}

Document text:
{text}
"""


def call_ollama(prompt: str) -> str:
    try:
        response = ollama.chat(
            model=MODEL,
            messages=[{"role": "user", "content": prompt}],
            options={"temperature": 0.1},
        )
        return response["message"]["content"]
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Ollama error: {str(e)}")


def parse_json_from_response(text: str) -> dict:
    """Try to extract a JSON object from the model output."""
    text = re.sub(r"```(?:json)?\s*", "", text)
    text = re.sub(r"```", "", text).strip()

    match = re.search(r"\{.*\}", text, re.DOTALL)
    if match:
        try:
            return json.loads(match.group(0))
        except json.JSONDecodeError:
            pass
    return {"raw_output": text, "error": "Could not parse JSON"}


def clean_extracted(data: dict) -> dict:
    """Keep only recommendation-relevant fields and clean them."""
    if not isinstance(data, dict):
        return {
            "skills": [],
            "interests": [],
            "work_positions": [],
            "taken_courses": [],
            "education": []
        }

    def clean_list_of_strings(items):
        if not isinstance(items, list):
            return []
        cleaned = []
        for item in items:
            if isinstance(item, str):
                s = item.strip()
                if s:
                    cleaned.append(s)
        # Deduplicate while preserving order
        return list(dict.fromkeys(cleaned))

    def clean_positions(items):
        if not isinstance(items, list):
            return []
        result = []
        for item in items:
            if not isinstance(item, dict):
                continue
            pos = {
                "position": (item.get("position") or "").strip() or None,
                "description": (item.get("description") or "").strip() or None,
            }
            if pos["position"] or pos["description"]:
                result.append(pos)
        return result

    def clean_courses(items):
        if not isinstance(items, list):
            return []
        result = []
        for item in items:
            if not isinstance(item, dict):
                continue
            course = {
                "name": (item.get("name") or "").strip() or None,
                "code": (item.get("code") or "").strip() or None,
                "grade": (item.get("grade") or "").strip() or None,
                "credits": item.get("credits"),
            }
            if course["name"] or course["code"]:
                result.append(course)
        return result

    def clean_education(items):
        if not isinstance(items, list):
            return []
        result = []
        for item in items:
            if not isinstance(item, dict):
                continue
            edu = {
                "degree": (item.get("degree") or "").strip() or None,
                "university": (item.get("university") or "").strip() or None,
                "period": (item.get("period") or "").strip() or None,
            }
            if edu["degree"] or edu["university"]:
                result.append(edu)
        return result

    return {
        "skills": clean_list_of_strings(data.get("skills")),
        "interests": clean_list_of_strings(data.get("interests")),
        "work_positions": clean_positions(data.get("work_positions")),
        "taken_courses": clean_courses(data.get("taken_courses")),
        "education": clean_education(data.get("education")),
    }


@app.get("/", response_class=HTMLResponse)
def upload_page():
    return """
    <!DOCTYPE html>
    <html>
    <head>
        <title>Transcript & CV Reader</title>
        <style>
            body { font-family: system-ui, sans-serif; max-width: 800px; margin: 40px auto; padding: 20px; }
            h1 { color: #333; }
            input, button { margin: 10px 0; padding: 8px; font-size: 16px; }
            button { background: #0066cc; color: white; border: none; cursor: pointer; }
            #result { white-space: pre-wrap; background: #f5f5f5; padding: 15px; border-radius: 6px; margin-top: 20px; }
        </style>
    </head>
    <body>
        <h1>Transcript & CV Reader</h1>
        <p>Upload a PDF. The system will auto-detect whether it is a transcript or a CV and extract skills, interests, positions, and courses.</p>
        <form id="form">
            <input type="file" id="file" accept=".pdf" required><br>
            <label>
                <input type="checkbox" id="forceCv"> Force as CV
            </label><br>
            <button type="submit">Extract</button>
        </form>
        <div id="result"></div>

        <script>
            document.getElementById("form").onsubmit = async (e) => {
                e.preventDefault();
                const file = document.getElementById("file").files[0];
                const forceCv = document.getElementById("forceCv").checked;
                const formData = new FormData();
                formData.append("file", file);

                const url = forceCv ? "/extract?doc_type=cv" : "/extract";
                document.getElementById("result").textContent = "Processing...";

                const resp = await fetch(url, { method: "POST", body: formData });
                const data = await resp.json();
                document.getElementById("result").textContent = JSON.stringify(data, null, 2);
            };
        </script>
    </body>
    </html>
    """


@app.post("/extract", response_model=ExtractionResult)
async def extract_document(
        file: UploadFile = File(...),
        doc_type: Optional[str] = None,
):
    if not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are supported")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Empty file")

    text = extract_text_from_pdf(content)
    if not text:
        raise HTTPException(status_code=400, detail="Could not extract any text from the PDF")

    detected = doc_type or detect_doc_type(text)

    max_chars = 14000
    truncated = text[:max_chars]
    if len(text) > max_chars:
        truncated += "\n\n[... document truncated ...]"

    prompt = build_prompt(truncated, detected)
    raw_response = call_ollama(prompt)
    parsed = parse_json_from_response(raw_response)
    cleaned = clean_extracted(parsed)

    return ExtractionResult(
        document_type=detected,
        raw_text_preview=truncated[:400] + ("..." if len(truncated) > 400 else ""),
        extracted=cleaned,
    )


@app.get("/health")
def health():
    return {"status": "ok", "model": MODEL}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
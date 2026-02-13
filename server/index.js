require('dotenv').config();
const express = require('express');
const path = require('path');
const CanvasAPI = require('./canvas-api');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

// ---------------------------------------------------------------------------
// In-memory stores
// ---------------------------------------------------------------------------
let manualAssignments = [];
let nextManualId = 1;
let priorityOverrides = {}; // keyed by assignment id (canvas or manual)

// ---------------------------------------------------------------------------
// Canvas API middleware — attaches canvas client from env vars
// ---------------------------------------------------------------------------
function canvasClient(req, res, next) {
  const url = process.env.CANVAS_API_URL;
  const token = process.env.CANVAS_API_TOKEN;
  if (!url || !token) {
    return res.status(503).json({
      error: 'Canvas API not configured. Set CANVAS_API_URL and CANVAS_API_TOKEN in .env',
    });
  }
  req.canvas = new CanvasAPI(url, token);
  next();
}

// ---------------------------------------------------------------------------
// API Routes
// ---------------------------------------------------------------------------

// Health / connection check
app.get('/api/status', canvasClient, async (req, res) => {
  try {
    const profile = await req.canvas.getUserProfile();
    res.json({ connected: true, user: profile.name });
  } catch (err) {
    res.json({ connected: false, error: err.message });
  }
});

// Get all active courses
app.get('/api/courses', canvasClient, async (req, res) => {
  try {
    const courses = await req.canvas.getCourses();
    res.json(courses);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get all assignments across courses
app.get('/api/assignments', canvasClient, async (req, res) => {
  try {
    const courses = await req.canvas.getCourses();
    const courseIds = courses.map((c) => c.id);
    const assignments = await req.canvas.getAllAssignments(courseIds);

    // Attach course names
    const courseMap = Object.fromEntries(courses.map((c) => [c.id, c]));
    const enriched = assignments.map((a) => ({
      ...a,
      courseName: courseMap[a.courseId]?.name || 'Unknown Course',
      courseCode: courseMap[a.courseId]?.code || '',
    }));

    // Merge manual assignments
    const all = [...enriched, ...manualAssignments];
    res.json(all);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get grades for all courses
app.get('/api/grades', canvasClient, async (req, res) => {
  try {
    const courses = await req.canvas.getCourses();
    const grades = courses
      .filter((c) => c.currentScore !== null || c.finalScore !== null)
      .map((c) => ({
        courseId: c.id,
        name: c.name,
        code: c.code,
        currentScore: c.currentScore,
        currentGrade: c.currentGrade,
        finalScore: c.finalScore,
        finalGrade: c.finalGrade,
      }));
    res.json(grades);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Set priority on any assignment (canvas or manual)
app.put('/api/assignments/:id/priority', (req, res) => {
  const { priority } = req.body;
  if (!['none', 'low', 'medium', 'high'].includes(priority)) {
    return res.status(400).json({ error: 'Priority must be none, low, medium, or high.' });
  }
  priorityOverrides[req.params.id] = priority;
  res.json({ id: req.params.id, priority });
});

// Get all priority overrides
app.get('/api/priorities', (_req, res) => {
  res.json(priorityOverrides);
});

// Add a manual assignment
app.post('/api/assignments/manual', (req, res) => {
  const { name, course, dueAt, notes, priority } = req.body;
  if (!name) return res.status(400).json({ error: 'Assignment name is required.' });

  const id = `manual-${nextManualId++}`;
  const assignment = {
    id,
    courseId: null,
    name,
    courseName: course || 'Personal',
    courseCode: '',
    dueAt: dueAt || null,
    pointsPossible: null,
    htmlUrl: null,
    submissionTypes: [],
    status: 'not_started',
    description: notes || null,
    source: 'manual',
    priority: priority || 'none',
  };

  if (priority && priority !== 'none') {
    priorityOverrides[id] = priority;
  }

  manualAssignments.push(assignment);
  res.status(201).json(assignment);
});

// Update manual assignment status
app.patch('/api/assignments/manual/:id', (req, res) => {
  const item = manualAssignments.find((a) => a.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'Not found' });

  const { status, name, dueAt, notes } = req.body;
  if (status) item.status = status;
  if (name) item.name = name;
  if (dueAt !== undefined) item.dueAt = dueAt;
  if (notes !== undefined) item.description = notes;

  res.json(item);
});

// Delete manual assignment
app.delete('/api/assignments/manual/:id', (req, res) => {
  const idx = manualAssignments.findIndex((a) => a.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Not found' });
  manualAssignments.splice(idx, 1);
  res.json({ deleted: true });
});

// ---------------------------------------------------------------------------
// Fallback — serve frontend
// ---------------------------------------------------------------------------
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`\n  Canvas Organizer running at http://localhost:${PORT}\n`);
});

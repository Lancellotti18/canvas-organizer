const fetch = require('node-fetch');

class CanvasAPI {
  constructor(baseUrl, token) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.token = token;
    this.headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  }

  async request(endpoint, params = {}) {
    const url = new URL(`${this.baseUrl}/api/v1${endpoint}`);
    Object.entries(params).forEach(([key, val]) =>
      url.searchParams.append(key, val)
    );

    const res = await fetch(url.toString(), { headers: this.headers });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Canvas API ${res.status}: ${body}`);
    }
    return res.json();
  }

  // Paginate through all results for endpoints that return lists
  async requestAll(endpoint, params = {}) {
    let results = [];
    let page = 1;
    const perPage = 50;

    while (true) {
      const data = await this.request(endpoint, {
        ...params,
        per_page: perPage,
        page,
      });
      if (!Array.isArray(data) || data.length === 0) break;
      results = results.concat(data);
      if (data.length < perPage) break;
      page++;
    }
    return results;
  }

  async getCourses() {
    const courses = await this.requestAll('/courses', {
      enrollment_state: 'active',
      include: ['term', 'total_scores', 'total_students'],
      state: ['available'],
    });

    return courses.map((c) => {
      const enrollment = c.enrollments?.[0];
      return {
        id: c.id,
        name: c.name,
        code: c.course_code,
        term: c.term ? c.term.name : null,
        enrollmentType: enrollment?.type || 'student',
        currentScore: enrollment?.computed_current_score ?? null,
        currentGrade: enrollment?.computed_current_grade ?? null,
        finalScore: enrollment?.computed_final_score ?? null,
        finalGrade: enrollment?.computed_final_grade ?? null,
      };
    });
  }

  async getAssignments(courseId) {
    const assignments = await this.requestAll(
      `/courses/${courseId}/assignments`,
      {
        order_by: 'due_at',
        include: ['submission'],
      }
    );

    return assignments.map((a) => ({
      id: a.id,
      courseId,
      name: a.name,
      dueAt: a.due_at,
      pointsPossible: a.points_possible,
      htmlUrl: a.html_url,
      submissionTypes: a.submission_types,
      status: this.deriveStatus(a),
      description: a.description
        ? a.description.replace(/<[^>]*>/g, '').substring(0, 200)
        : null,
      source: 'canvas',
    }));
  }

  deriveStatus(assignment) {
    const sub = assignment.submission;
    if (!sub) return 'not_started';
    if (sub.workflow_state === 'submitted' || sub.workflow_state === 'graded')
      return 'submitted';
    if (sub.workflow_state === 'pending_review') return 'in_progress';
    if (sub.attempt && sub.attempt > 0) return 'in_progress';
    return 'not_started';
  }

  async getAllAssignments(courseIds) {
    const results = await Promise.all(
      courseIds.map((id) =>
        this.getAssignments(id).catch((err) => {
          console.error(`Failed to fetch assignments for course ${id}:`, err.message);
          return [];
        })
      )
    );
    return results.flat();
  }

  async getUserProfile() {
    return this.request('/users/self/profile');
  }
}

module.exports = CanvasAPI;

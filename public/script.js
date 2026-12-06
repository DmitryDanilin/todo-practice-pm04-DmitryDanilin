import { filterTasks } from './task-filter.mjs';
// Продолжение собственного ToDo: форма todo-form и функция renderTodos.
// Теперь вместо массива в памяти используем HTTP API и SQLite на сервере.
const form = document.getElementById('todo-form');
const input = document.getElementById('todo-text');
const todoList = document.getElementById('todo-list');
const categoryInput = document.getElementById('todo-category');
const categoryFilter = document.getElementById('category-filter');
const searchInput = document.getElementById('task-search');
const clearSearch = document.getElementById('clear-search');
const dialog = document.getElementById('edit-dialog');
const editForm = document.getElementById('edit-form');
const editTitle = document.getElementById('edit-title');
const editCategory = document.getElementById('edit-category');
const saveStatus = document.getElementById('save-status');
let todos = [];
let statusFilter = 'all';
let editingId = null;
let busy = false;
let ready = false;

async function request(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: options.body ? { 'Content-Type': 'application/json' } : {},
  });
  if (response.status === 204) return null;
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Сервер не смог выполнить действие.');
  return data;
}

function showError(error) {
  document.getElementById('error-text').textContent = error.message === 'Failed to fetch'
    ? 'Нет связи с сервером. Проверьте, что окно ToDo запущено, и повторите действие.'
    : error.message;
  document.getElementById('error-message').hidden = false;
  saveStatus.textContent = 'Ошибка соединения или сохранения';
  saveStatus.dataset.state = 'error';
}

function clearError() {
  document.getElementById('error-message').hidden = true;
  document.getElementById('edit-error').hidden = true;
  saveStatus.textContent = 'Сохранено';
  saveStatus.dataset.state = 'ok';
}

function setBusy(value) {
  busy = value;
  for (const control of document.querySelectorAll('#todo-form input, #todo-form select, #todo-form button, #todo-list input, #todo-list button, #edit-form input, #edit-form select, #save-edit')) {
    control.disabled = value || !ready;
  }
  document.getElementById('cancel-edit').disabled = value;
  document.getElementById('close-dialog').disabled = value;
  categoryFilter.disabled = !ready;
  searchInput.disabled = !ready;
  clearSearch.disabled = !ready || !searchInput.value;
  todoList.setAttribute('aria-busy', String(value));
  if (value) {
    saveStatus.textContent = 'Сохранение…';
    saveStatus.dataset.state = 'busy';
  }
}

function fillCategories(categories) {
  const targets = [categoryInput, editCategory, categoryFilter];
  for (const select of targets) {
    const previous = select.value;
    select.replaceChildren();
    const first = new Option(select === categoryFilter ? 'Все категории' : 'Без категории', select === categoryFilter ? 'all' : '');
    select.add(first);
    if (select === categoryFilter) select.add(new Option('Без категории', 'none'));
    for (const category of categories) select.add(new Option(category.name, String(category.id)));
    if ([...select.options].some((option) => option.value === previous)) select.value = previous;
  }
}

function visibleTasks() {
  return filterTasks(todos, { query: searchInput.value, status: statusFilter, category: categoryFilter.value });
}

function renderTodos() {
  const completed = todos.filter((todo) => todo.completed).length;
  document.getElementById('task-total').textContent = todos.length;
  document.getElementById('progress-label').textContent = `${completed} из ${todos.length} выполнено`;
  document.getElementById('task-progress').max = todos.length || 1;
  document.getElementById('task-progress').value = completed;
  document.getElementById('count-all').textContent = todos.length;
  document.getElementById('count-active').textContent = todos.length - completed;
  document.getElementById('count-completed').textContent = completed;

  const visible = visibleTasks();
  document.getElementById('search-summary').textContent = `Показано: ${visible.length} из ${todos.length}`;
  clearSearch.disabled = !ready || !searchInput.value;
  const model = { todos: visible.map((todo) => ({ ...todo, done: todo.completed })), hash: '#/' };
  const rendered = window.TodoApp.render_main(model);
  todoList.replaceChildren(...rendered.childNodes);
  document.getElementById('empty-state').hidden = visible.length > 0 || !ready;
  const noTasks = todos.length === 0;
  document.getElementById('empty-title').textContent = noTasks ? 'Начните с одной задачи' : 'Ничего не найдено';
  document.getElementById('empty-description').textContent = noTasks
    ? 'Добавьте её в поле выше. Остальное — по порядку.'
    : 'Измените запрос или выберите другой фильтр.';
  document.getElementById('list-announcement').textContent = `Показано задач: ${visible.length}. Всего: ${todos.length}. Выполнено: ${completed}.`;
}

async function refreshTasks() {
  todos = await request('/api/tasks');
  renderTodos();
}

async function mutate(action, onSuccess = () => {}) {
  if (busy) return;
  clearError();
  setBusy(true);
  try {
    await action();
    onSuccess();
    await refreshTasks();
    clearError();
  } catch (error) {
    showError(error);
    if (dialog.open) {
      document.getElementById('edit-error').textContent = error.message;
      document.getElementById('edit-error').hidden = false;
    }
  } finally {
    setBusy(false);
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const title = input.value.trim();
  if (!title) { input.setCustomValidity('Введите название задачи.'); input.reportValidity(); return; }
  const categoryId = categoryInput.value ? Number(categoryInput.value) : null;
  void mutate(() => request('/api/tasks', { method: 'POST', body: JSON.stringify({ title, categoryId }) }), () => {
    input.value = '';
    // mutate пока ещё блокирует поле; возвращаем фокус после разблокировки.
    setTimeout(() => input.focus(), 0);
  });
});
input.addEventListener('input', () => input.setCustomValidity(''));

todoList.addEventListener('change', (event) => {
  if (!event.target.matches('.task-checkbox')) return;
  const id = Number(event.target.closest('li').dataset.id);
  const completed = event.target.checked;
  // Сохраняем старое состояние до ответа сервера, чтобы ошибка не выглядела как успех.
  event.target.checked = !completed;
  void mutate(() => request(`/api/tasks/${id}`, { method: 'PATCH', body: JSON.stringify({ completed }) }));
});

todoList.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button || busy) return;
  const id = Number(button.closest('li').dataset.id);
  if (button.dataset.action === 'delete') {
    void mutate(() => request(`/api/tasks/${id}`, { method: 'DELETE' }));
  } else {
    const todo = todos.find((item) => item.id === id);
    editingId = id;
    editTitle.value = todo.title;
    editTitle.setCustomValidity('');
    editCategory.value = todo.categoryId === null ? '' : String(todo.categoryId);
    document.getElementById('edit-error').hidden = true;
    dialog.showModal();
    editTitle.focus();
  }
});

editForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const title = editTitle.value.trim();
  if (!title) { editTitle.setCustomValidity('Введите название задачи.'); editTitle.reportValidity(); return; }
  const categoryId = editCategory.value ? Number(editCategory.value) : null;
  void mutate(() => request(`/api/tasks/${editingId}`, { method: 'PATCH', body: JSON.stringify({ title, categoryId }) }), () => dialog.close());
});
editTitle.addEventListener('input', () => editTitle.setCustomValidity(''));
document.getElementById('cancel-edit').addEventListener('click', () => dialog.close());
document.getElementById('close-dialog').addEventListener('click', () => dialog.close());
dialog.addEventListener('cancel', (event) => { if (busy) event.preventDefault(); });

document.getElementById('status-filters').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-status]');
  if (!button) return;
  statusFilter = button.dataset.status;
  for (const filter of document.querySelectorAll('[data-status]')) {
    const selected = filter === button;
    filter.classList.toggle('selected', selected);
    filter.setAttribute('aria-pressed', String(selected));
  }
  renderTodos();
  setBusy(busy);
});
categoryFilter.addEventListener('change', () => { renderTodos(); setBusy(busy); });
searchInput.addEventListener('input', () => { renderTodos(); setBusy(busy); });
clearSearch.addEventListener('click', () => { searchInput.value = ''; renderTodos(); setBusy(busy); searchInput.focus(); });

async function load() {
  if (busy) return;
  setBusy(true);
  document.getElementById('loading-message').hidden = false;
  try {
    const [categories, tasks] = await Promise.all([request('/api/categories'), request('/api/tasks')]);
    todos = tasks;
    ready = true;
    fillCategories(categories);
    renderTodos();
    clearError();
  } catch (error) {
    showError(error);
  } finally {
    document.getElementById('loading-message').hidden = true;
    setBusy(false);
  }
}
document.getElementById('retry-button').addEventListener('click', () => { void load(); });
void load();

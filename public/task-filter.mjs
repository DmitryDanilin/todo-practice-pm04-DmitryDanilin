const normalize = (text) => text.normalize('NFC').trim().toLocaleLowerCase('ru');

export function filterTasks(tasks, { query = '', status = 'all', category = 'all' } = {}) {
  const search = normalize(query);
  return tasks.filter((task) => {
    const statusMatches = status === 'all' || (status === 'completed' ? task.completed : !task.completed);
    const categoryMatches = category === 'all' || (category === 'none' ? task.categoryId === null : task.categoryId === Number(category));
    return statusMatches && categoryMatches && normalize(task.title).includes(search);
  });
}

const mauritiusDate = new Intl.DateTimeFormat('en', {
  timeZone: 'Indian/Mauritius', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function dateInMauritius(now = new Date()) {
  const parts = Object.fromEntries(mauritiusDate.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}`;
}

export function dueTasks(page, today) {
  return page.blocks.flatMap(block => {
    if (block.type !== 'task' || block.completed || !block.dueDate || block.dueDate > today || !block.text.trim()) return [];
    return [{
      blockId: block.id, text: block.text.trim(), dueDate: block.dueDate,
      pageId: page.id, pageTitle: page.title,
    }];
  });
}

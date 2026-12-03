using System.Xml.Linq;
using SystemNotebook;
using Microsoft.Windows.AppNotifications;

var statePath = AppContext.BaseDirectory;
var log = Path.Combine(statePath, "reminders.log");
var today = new Uri("http://127.0.0.1:8080/workspace?view=today");

try
{
    if (args is ["--test"])
    {
        await Notify("System Workbench reminder test", "Windows reminders are working.", "test", DateTimeOffset.UtcNow.AddHours(1));
        return 0;
    }

    if (args is not ["--daily", var dataPath]) throw new ArgumentException("Use --daily <data folder> or --test.");
    DailyReminder.Run(dataPath, statePath, DateTimeOffset.UtcNow, (counts, day, expiry) =>
    {
        var title = counts.Total == 1 ? "1 task needs attention" : $"{counts.Total} tasks need attention";
        Notify(title, $"{counts.Overdue} overdue · {counts.DueToday} due today", day, expiry).GetAwaiter().GetResult();
    }, WriteLog);
    return 0;
}
catch (Exception error)
{
    WriteLog(error.Message);
    return 1;
}

void WriteLog(string message) => File.AppendAllText(log, $"{DateTimeOffset.Now:O} {message}{Environment.NewLine}");

async Task Notify(string title, string message, string tag, DateTimeOffset expiry)
{
    if (!AppNotificationManager.IsSupported()) throw new InvalidOperationException("Windows app notifications are unavailable for this session.");
    var manager = AppNotificationManager.Default;
    manager.Register();
    try
    {
        if (manager.Setting != AppNotificationSetting.Enabled)
            throw new InvalidOperationException($"Windows app notifications are disabled ({manager.Setting}).");

        // Keep the group so an upgrade can recognize an already-posted daily reminder.
        const string group = "Architech";
        // Recover a successful post if saving the daily marker was interrupted.
        if (tag != "test" && (await manager.GetAllAsync()).Any(item => item.Tag == tag && item.Group == group)) return;
        var payload = new XElement("toast", new XAttribute("activationType", "protocol"), new XAttribute("launch", today),
            new XElement("visual", new XElement("binding", new XAttribute("template", "ToastGeneric"),
                new XElement("text", title), new XElement("text", message))),
            new XElement("actions", new XElement("action", new XAttribute("content", "Open Today"),
                new XAttribute("arguments", today), new XAttribute("activationType", "protocol"))));
        var notification = new AppNotification(payload.ToString(SaveOptions.DisableFormatting))
        {
            Tag = tag,
            Group = group,
            Expiration = expiry,
        };
        manager.Show(notification);
        if (notification.Id == 0) throw new InvalidOperationException("Windows did not accept the reminder.");
    }
    finally
    {
        manager.Unregister();
    }
}

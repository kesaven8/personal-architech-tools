using System.Globalization;
using System.Text.Json;

namespace SystemNotebook;

internal readonly record struct TaskCounts(int DueToday, int Overdue)
{
    public int Total => DueToday + Overdue;
}

internal static class DailyReminder
{
    private const string DatePattern = "yyyy-MM-dd";
    private static readonly TimeZoneInfo Mauritius = TimeZoneInfo.FindSystemTimeZoneById("Indian/Mauritius");

    public static TaskCounts CountTasks(string dataPath, DateOnly date, Action<string> log)
    {
        var workspace = Path.Combine(dataPath, "workspace");
        var dueToday = 0;
        var overdue = 0;
        if (!Directory.Exists(dataPath))
            throw new DirectoryNotFoundException($"The System Workbench data folder is unavailable: {dataPath}");

        try
        {
            foreach (var file in Directory.EnumerateFiles(workspace, "*.json"))
            {
                if (!Guid.TryParseExact(Path.GetFileNameWithoutExtension(file), "D", out _)) continue;
                try
                {
                    // System Workbench saves by renaming a temporary file over the original.
                    using var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                    using var page = JsonDocument.Parse(stream);
                    if (page.RootElement.GetProperty("version").GetInt32() != 1) throw new JsonException("Unrecognized page version.");
                    var tasks = page.RootElement.GetProperty("blocks").EnumerateArray();
                    var pageDueToday = 0;
                    var pageOverdue = 0;
                    foreach (var task in tasks)
                    {
                        if (task.GetProperty("type").GetString() != "task" || task.GetProperty("completed").GetBoolean()) continue;
                        if (string.IsNullOrWhiteSpace(task.GetProperty("text").GetString())) continue;
                        var deadline = task.GetProperty("dueDate").GetString();
                        if (deadline is null) continue;
                        if (!DateOnly.TryParseExact(deadline, DatePattern, CultureInfo.InvariantCulture, DateTimeStyles.None, out var dueDate))
                            throw new JsonException("Invalid task deadline.");
                        if (dueDate < date) pageOverdue++;
                        if (dueDate == date) pageDueToday++;
                    }
                    dueToday += pageDueToday;
                    overdue += pageOverdue;
                }
                catch (FileNotFoundException) { /* A page was deleted during the scan. */ }
                catch (Exception error) when (error is JsonException or KeyNotFoundException or InvalidOperationException or FormatException)
                {
                    log($"Skipped an invalid page: {file} ({error.GetType().Name}).");
                }
            }
        }
        catch (DirectoryNotFoundException) when (!Directory.Exists(workspace) && Directory.Exists(dataPath))
        {
            // A new workspace has no pages directory until the first page is saved.
        }
        return new TaskCounts(dueToday, overdue);
    }

    public static void Run(string dataPath, string statePath, DateTimeOffset now,
        Action<TaskCounts, string, DateTimeOffset> send, Action<string> log)
    {
        var local = TimeZoneInfo.ConvertTime(now, Mauritius);
        if (local.Hour < 8) return;
        var date = DateOnly.FromDateTime(local.DateTime);
        var day = date.ToString(DatePattern, CultureInfo.InvariantCulture);
        var marker = Path.Combine(statePath, "last-check.txt");
        using var runLock = new FileStream(Path.Combine(statePath, "reminder.lock"), FileMode.OpenOrCreate, FileAccess.Write, FileShare.None);
        if (File.Exists(marker) && File.ReadAllText(marker).StartsWith(day + " ", StringComparison.Ordinal)) return;

        var counts = CountTasks(dataPath, date, log);
        if (counts.Total > 0)
        {
            var midnight = new DateTimeOffset(local.Date.AddDays(1), local.Offset);
            send(counts, day, midnight);
        }

        var temporary = marker + ".tmp";
        File.WriteAllText(temporary, $"{day} {(counts.Total > 0 ? "sent" : "empty")}");
        File.Move(temporary, marker, overwrite: true);
    }
}

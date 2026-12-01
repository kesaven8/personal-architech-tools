using System.Globalization;
using System.Text.Json;
using SystemNotebook;

using var fixture = JsonDocument.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "task-deadlines.json")));
var data = Directory.CreateTempSubdirectory("system-notebook-reminder-checks-");
try
{
    var state = Directory.CreateDirectory(Path.Combine(data.FullName, "state")).FullName;
    var workspace = Directory.CreateDirectory(Path.Combine(data.FullName, "workspace")).FullName;
    var page = Path.Combine(workspace, $"{Guid.NewGuid():D}.json");
    File.WriteAllText(page, JsonSerializer.Serialize(new { version = 1, blocks = fixture.RootElement.GetProperty("blocks") }));
    foreach (var check in fixture.RootElement.GetProperty("checks").EnumerateArray())
    {
        var instant = check.GetProperty("instant").GetDateTimeOffset();
        var local = TimeZoneInfo.ConvertTimeBySystemTimeZoneId(instant, "Indian/Mauritius");
        var date = DateOnly.FromDateTime(local.DateTime);
        Equal(check.GetProperty("date").GetString(), date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture));
        Equal(new TaskCounts(check.GetProperty("due").GetInt32(), check.GetProperty("overdue").GetInt32()),
            DailyReminder.CountTasks(data.FullName, date, UnexpectedLog));
    }

    var sends = new List<(TaskCounts Counts, string Day)>();
    void Send(TaskCounts counts, string day, DateTimeOffset _) => sends.Add((counts, day));
    void Run(string time) => DailyReminder.Run(data.FullName, state, DateTimeOffset.Parse(time, CultureInfo.InvariantCulture), Send, UnexpectedLog);
    Run("2026-11-25T03:59:59Z");
    Equal(0, sends.Count);
    var eight = DateTimeOffset.Parse("2026-11-25T04:00:00Z", CultureInfo.InvariantCulture);
    try
    {
        DailyReminder.Run(data.FullName, state, eight, (_, _, _) => throw new IOException("Simulated delivery failure"), UnexpectedLog);
        throw new InvalidOperationException("Expected the delivery failure to be reported.");
    }
    catch (IOException error) when (error.Message == "Simulated delivery failure") { }
    Equal(false, File.Exists(Path.Combine(state, "last-check.txt")));
    Run("2026-11-25T07:00:00Z");
    Run("2026-11-25T07:15:00Z");
    Equal(1, sends.Count);
    Equal((new TaskCounts(1, 1), "2026-11-25"), sends[0]);
    Run("2026-11-26T04:00:00Z");
    Equal((new TaskCounts(1, 2), "2026-11-26"), sends[1]);
    File.Delete(page);
    Run("2026-11-27T04:00:00Z");
    Equal(2, sends.Count);
    Equal("2026-11-27 empty", File.ReadAllText(Path.Combine(state, "last-check.txt")));
    Console.WriteLine("Reminder checks passed.");
}
finally
{
    data.Delete(recursive: true);
}

static void UnexpectedLog(string message) => throw new InvalidOperationException(message);

static void Equal<T>(T expected, T actual)
{
    if (!EqualityComparer<T>.Default.Equals(expected, actual)) throw new InvalidOperationException($"Expected {expected}, got {actual}.");
}

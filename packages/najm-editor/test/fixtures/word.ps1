# What a person does to an exported letter in Word, done by Word itself (see ../word-letters.ts):
#   bun test/fixtures/word.ts <folder>              writes fr.docx and ar.docx there
#   powershell -File word.ps1 -dir <folder>         opens them, changes them, saves fr-word.docx and ar-word.docx, and prints every one to PDF
# Windows PowerShell reads this file by its mark: keep it in UTF-8 with one.
param([Parameter(Mandatory)][string]$dir, [switch]$only_print)
$edits = @{
  fr = @{ find = 'avec soin'; by = 'au plus vite'; added = 'Une ligne de plus, écrite dans Word.'; item = 'Stylos bleus'; cell = 'Encre et papier'; row = 'Total' }
  ar = @{ find = 'بعناية'; by = 'في أقرب وقت'; added = 'سطر أضيف في وورد.'; item = 'أقلام زرقاء'; cell = 'حبر وورق'; row = 'المجموع' }
}
$word = New-Object -ComObject Word.Application
$word.Visible = $false; $word.DisplayAlerts = 0
# What Word corrects by itself while one types would change what the edit says.
$corrections = $word.Options.AutoFormatAsYouTypeReplaceQuotes; $word.Options.AutoFormatAsYouTypeReplaceQuotes = $false
try {
  foreach ($file in (Get-ChildItem $dir -Filter *.docx)) {
    $doc = $word.Documents.Open($file.FullName, $false, $true)
    $doc.ExportAsFixedFormat("$dir\$($file.BaseName).pdf", 17)
    "$($file.BaseName) : $($doc.ComputeStatistics(2)) pages, $($doc.OMaths.Count) equations, $($doc.Tables.Count) tables"
    $doc.Close([ref]0)
  }
  if (-not $only_print) { foreach ($language in 'fr', 'ar') {
    $edit = $edits[$language]
    $doc = $word.Documents.Open("$dir\$language.docx", $false, $false)
    # Some words replaced, the new ones in colour.
    $range = $doc.Content
    if (-not $range.Find.Execute($edit.find)) { throw "$language : words not found" }
    $range.Text = $edit.by
    $range.Font.Color = 12611584
    # A line under them.
    $word.Selection.SetRange($range.Paragraphs(1).Range.End - 1, $range.Paragraphs(1).Range.End - 1)
    $word.Selection.TypeParagraph(); $word.Selection.TypeText($edit.added)
    # A denominator and an exponent.
    $math = $doc.OMaths(1)
    $fractions = @($math.Functions | Where-Object { $_.Type -eq 7 })
    $fractions[1].Frac.Den.Range.Text = '5'
    $power = @($math.Functions | Where-Object { $_.Type -eq 19 })[-1]
    $power.ScrSup.Sup.Range.Text = '3'
    # One more item of the list.
    $items = @($doc.ListParagraphs)
    $end = ($items | ForEach-Object { $_.Range.End } | Measure-Object -Maximum).Maximum - 1
    $word.Selection.SetRange($end, $end)
    $word.Selection.TypeParagraph(); $word.Selection.TypeText($edit.item)
    # A joined cell, and a row under it.
    $table = $doc.Tables(1)
    $table.Cell(3, 1).Range.Text = $edit.cell
    $table.Cell(3, 1).Select(); $word.Selection.InsertRowsBelow(1)
    $table.Cell(4, 1).Range.Text = $edit.row
    # Neither who wrote it nor where.
    $doc.RemoveDocumentInformation(4); $doc.RemoveDocumentInformation(8)
    $doc.SaveAs([ref]"$dir\$language-word.docx", [ref]16)
    $doc.ExportAsFixedFormat("$dir\$language-word.pdf", 17)
    "$language changed"
    $doc.Close([ref]0)
  } }
} finally { $word.Options.AutoFormatAsYouTypeReplaceQuotes = $corrections; $word.Quit() }

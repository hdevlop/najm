# A bilingual test written in Word itself: a heading, French and Arabic lines, a bulleted and a numbered list, an equation, a table and a picture.
#   powershell -File w3-word.ps1 -out <folder>\w3-word.docx -png <this folder>\flag.png
# The writing screen's check opens it (../../integration/playground/run.ts). Kept in UTF-8 with its mark, as word.ps1.
param([Parameter(Mandatory)][string]$out, [Parameter(Mandatory)][string]$png)
$word = New-Object -ComObject Word.Application
$word.Visible = $false; $word.DisplayAlerts = 0
try {
  $doc = $word.Documents.Add()
  $sel = $word.Selection
  $sel.Style = $doc.Styles.Item(-2)
  $sel.TypeText('Contrôle de mathématiques')
  $sel.TypeParagraph()
  $sel.Style = $doc.Styles.Item(-1)
  $sel.TypeText('Je réponds aux questions suivantes.')
  $sel.TypeParagraph()
  $sel.ParagraphFormat.ReadingOrder = 0
  $sel.TypeText('أجب عن الأسئلة التالية.')
  $sel.TypeParagraph()
  $sel.ParagraphFormat.ReadingOrder = 1
  $sel.Range.ListFormat.ApplyBulletDefault()
  $sel.TypeText('Premier point'); $sel.TypeParagraph()
  $sel.TypeText('Deuxième point'); $sel.TypeParagraph()
  $sel.Range.ListFormat.RemoveNumbers()
  $sel.Range.ListFormat.ApplyNumberDefault()
  $sel.TypeText('Question un'); $sel.TypeParagraph()
  $sel.TypeText('Question deux'); $sel.TypeParagraph()
  $sel.Range.ListFormat.RemoveNumbers()
  $start = $sel.Start
  $sel.TypeText('(a+b)/2')
  $null = $doc.OMaths.Add($doc.Range($start, $sel.End))
  $doc.OMaths.Item(1).BuildUp()
  $sel.EndKey(6) | Out-Null
  $sel.TypeParagraph()
  $table = $doc.Tables.Add($sel.Range, 2, 3)
  $table.Borders.Enable = $true
  $table.Cell(1, 1).Range.Text = 'Article'; $table.Cell(1, 2).Range.Text = 'الكمية'; $table.Cell(1, 3).Range.Text = 'Prix'
  $table.Cell(2, 1).Range.Text = 'Cahier'; $table.Cell(2, 2).Range.Text = '3'; $table.Cell(2, 3).Range.Text = '12,50'
  $sel.EndKey(6) | Out-Null
  $sel.TypeParagraph()
  $shape = $sel.InlineShapes.AddPicture($png)
  $shape.Width = 120; $shape.Height = 60
  $sel.TypeParagraph()
  $sel.TypeText('Fin du devoir.')
  # No author nor who changed it last, as the other fixtures.
  $doc.RemoveDocumentInformation(4); $doc.RemoveDocumentInformation(8)
  $doc.SaveAs2($out, 16)
  "made: $($doc.Tables.Count) tables, $($doc.OMaths.Count) equations, $($doc.InlineShapes.Count) pictures, $($doc.Paragraphs.Count) paragraphs"
  $doc.Close([ref]0)
} finally { $word.Quit() }

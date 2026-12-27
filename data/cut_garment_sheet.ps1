param(
    [Parameter(Mandatory=$true)][string]$InputPath,
    [Parameter(Mandatory=$true)][string]$OutDir,
    [Parameter(Mandatory=$true)][string]$SheetName,
    [int]$Cols = 3,
    [int]$Rows = 2,
    [int]$TargetWidth = 3504,
    [int]$TargetHeight = 2336
)

$fullPath = Join-Path $OutDir "$SheetName.png"
$halfPath = Join-Path $OutDir "${SheetName}_half.png"
$chromaScript = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) "chroma_cutout.ps1"

& $chromaScript -InputPath $InputPath -OutputPath $fullPath -TargetWidth $TargetWidth -TargetHeight $TargetHeight

$csharp = @"
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class GarmentSheetProcessor {
    private static int[] FindBounds(byte[] buf, int stride, int x0, int y0, int x1, int y1, int alphaThresh) {
        int minX = x1, minY = y1, maxX = x0, maxY = y0;
        bool found = false;
        for (int y = y0; y < y1; y++) {
            int row = y * stride;
            for (int x = x0; x < x1; x++) {
                if (buf[row + x * 4 + 3] >= alphaThresh) {
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                    found = true;
                }
            }
        }
        return found ? new[] { minX, minY, maxX, maxY } : null;
    }

    public static void RestoreHooksAndMeasure(string fullPath, string halfPath, int cols, int rows) {
        Bitmap bmp;
        using (var tmp = new Bitmap(fullPath)) {
            bmp = new Bitmap(tmp.Width, tmp.Height, PixelFormat.Format32bppArgb);
            using (var g0 = Graphics.FromImage(bmp)) {
                g0.DrawImage(tmp, 0, 0, tmp.Width, tmp.Height);
            }
        }
        using (bmp) {

            int W = bmp.Width, H = bmp.Height;
            int cw = W / cols, ch = H / rows;

            var rect = new Rectangle(0, 0, W, H);
            var data = bmp.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
            int bytes = Math.Abs(data.Stride) * H;
            byte[] buf = new byte[bytes];
            Marshal.Copy(data.Scan0, buf, 0, bytes);
            int stride = data.Stride;
            bmp.UnlockBits(data);

            // Find apex of each wooden hanger (topmost solid wood/clip cluster in each cell)
            var hookAnchors = new List<PointF>();
            for (int r = 0; r < rows; r++) {
                for (int c = 0; c < cols; c++) {
                    int cx0 = c * cw + 20, cx1 = (c + 1) * cw - 20;
                    int cy0 = r * ch + 10, cy1 = (r + 1) * ch - 10;
                    var b = FindBounds(buf, stride, cx0, cy0, cx1, cy1, 160);
                    if (b == null) { hookAnchors.Add(PointF.Empty); continue; }

                    // Scan down from b[1] to find the wooden hanger bar/triangle apex (solid pixels, width >= 40px)
                    int apexY = b[1];
                    float apexX = (b[0] + b[2]) / 2f;
                    for (int y = b[1]; y < Math.Min(cy1, b[1] + 240); y++) {
                        int rowOff = y * stride;
                        int count = 0;
                        int firstX = -1, lastX = -1;
                        for (int x = b[0]; x <= b[2]; x++) {
                            if (buf[rowOff + x * 4 + 3] >= 200) {
                                count++;
                                if (firstX < 0) firstX = x;
                                lastX = x;
                            }
                        }
                        if (count >= 40 && (lastX - firstX) >= 36) {
                            apexY = y;
                            // Measure horizontal midpoint 12px into the wooden bar so flat clip bars are dead-center even if tilted 1px
                            int midY = Math.Min(cy1 - 1, y + 12);
                            int mOff = midY * stride;
                            int mFirst = -1, mLast = -1;
                            for (int x = b[0]; x <= b[2]; x++) {
                                if (buf[mOff + x * 4 + 3] >= 200) {
                                    if (mFirst < 0) mFirst = x;
                                    mLast = x;
                                }
                            }
                            apexX = (mFirst >= 0) ? (mFirst + mLast) / 2f : (firstX + lastX) / 2f;
                            break;
                        }
                    }
                    // Clear any faint leftover original wire-hook pixels above apexY inside this cell
                    int clearTop = Math.Max(cy0, apexY - 140);
                    for (int y = clearTop; y < apexY; y++) {
                        int rowOff = y * stride;
                        for (int x = cx0; x < cx1; x++) {
                            buf[rowOff + x * 4] = 0;
                            buf[rowOff + x * 4 + 1] = 0;
                            buf[rowOff + x * 4 + 2] = 0;
                            buf[rowOff + x * 4 + 3] = 0;
                        }
                    }
                    hookAnchors.Add(new PointF(apexX, apexY));
                }
            }

            // Write cleaned pixel buffer back before drawing crisp hooks
            var dataClean = bmp.LockBits(rect, ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
            Marshal.Copy(buf, 0, dataClean.Scan0, bytes);
            bmp.UnlockBits(dataClean);

            // Draw crisp brushed-steel wire hooks right above each hanger apex
            using (var g = Graphics.FromImage(bmp)) {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                for (int idx = 0; idx < hookAnchors.Count; idx++) {
                    var pt = hookAnchors[idx];
                    if (pt == PointF.Empty) continue;
                    float ax = pt.X;
                    float ay = pt.Y + 4f; // seat stem slightly into wood apex

                    using (var path = new GraphicsPath()) {
                        // Stem straight up + classic curved hook opening to the left/right
                        path.AddLine(ax, ay, ax, ay - 26f);
                        path.AddBezier(
                            ax, ay - 26f,
                            ax, ay - 46f,
                            ax + 32f, ay - 52f,
                            ax + 30f, ay - 72f
                        );
                        path.AddBezier(
                            ax + 30f, ay - 72f,
                            ax + 28f, ay - 94f,
                            ax - 18f, ay - 96f,
                            ax - 22f, ay - 74f
                        );
                        path.AddBezier(
                            ax - 22f, ay - 74f,
                            ax - 23f, ay - 65f,
                            ax - 18f, ay - 58f,
                            ax - 12f, ay - 56f
                        );

                        using (var pDark = new Pen(Color.FromArgb(245, 118, 122, 128), 8.2f)) {
                            pDark.StartCap = LineCap.Round; pDark.EndCap = LineCap.Round; pDark.LineJoin = LineJoin.Round;
                            g.DrawPath(pDark, path);
                        }
                        using (var pMid = new Pen(Color.FromArgb(255, 186, 190, 196), 5.0f)) {
                            pMid.StartCap = LineCap.Round; pMid.EndCap = LineCap.Round; pMid.LineJoin = LineJoin.Round;
                            g.DrawPath(pMid, path);
                        }
                        using (var pHi = new Pen(Color.FromArgb(220, 234, 237, 240), 2.0f)) {
                            pHi.StartCap = LineCap.Round; pHi.EndCap = LineCap.Round; pHi.LineJoin = LineJoin.Round;
                            g.DrawPath(pHi, path);
                        }
                    }
                }
            }

            // Re-measure exact 1px bounds after hook restoration
            var data2 = bmp.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
            Marshal.Copy(data2.Scan0, buf, 0, bytes);
            bmp.UnlockBits(data2);

            for (int r = 0; r < rows; r++) {
                for (int c = 0; c < cols; c++) {
                    int cx0 = c * cw + 8, cx1 = (c + 1) * cw - 8;
                    int cy0 = r * ch + 4, cy1 = (r + 1) * ch - 4;
                    var b = FindBounds(buf, stride, cx0, cy0, cx1, cy1, 20);
                    int cellIdx = r * cols + c;
                    if (b != null) {
                        int px0 = Math.Max(0, b[0] - 6);
                        int py0 = Math.Max(0, b[1] - 6);
                        int px1 = Math.Min(W, b[2] + 6);
                        int py1 = Math.Min(H, b[3] + 6);
                        Console.WriteLine("CELL " + cellIdx + ": [" + px0 + ", " + py0 + ", " + px1 + ", " + py1 + "] w=" + (px1 - px0) + " h=" + (py1 - py0));
                    } else {
                        Console.WriteLine("CELL " + cellIdx + ": EMPTY");
                    }
                }
            }

            // Save full + half-size
            bmp.Save(fullPath, ImageFormat.Png);
            using (var half = new Bitmap(W / 2, H / 2, PixelFormat.Format32bppArgb)) {
                using (var gh = Graphics.FromImage(half)) {
                    gh.CompositingQuality = CompositingQuality.HighQuality;
                    gh.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    gh.SmoothingMode = SmoothingMode.HighQuality;
                    gh.DrawImage(bmp, 0, 0, W / 2, H / 2);
                }
                half.Save(halfPath, ImageFormat.Png);
            }
        }
    }
}
"@

Add-Type -TypeDefinition $csharp -ReferencedAssemblies System.Drawing
[GarmentSheetProcessor]::RestoreHooksAndMeasure($fullPath, $halfPath, $Cols, $Rows)
Write-Output "Done: $fullPath and $halfPath"

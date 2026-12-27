param(
    [Parameter(Mandatory=$true)][string]$InputPath,
    [Parameter(Mandatory=$true)][string]$OutputPath,
    [int]$TargetWidth = 2048,
    [int]$TargetHeight = 1360
)

$csharp = @"
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class ChromaKeyer {
    public static void Process(string inPath, string outPath, int tw, int th) {
        using (var src = new Bitmap(inPath))
        using (var dst = new Bitmap(tw, th, PixelFormat.Format32bppArgb)) {
            using (var g = Graphics.FromImage(dst)) {
                g.CompositingQuality = CompositingQuality.HighQuality;
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.SmoothingMode = SmoothingMode.HighQuality;
                g.DrawImage(src, 0, 0, tw, th);
            }

            var rect = new Rectangle(0, 0, tw, th);
            var data = dst.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
            int bytes = Math.Abs(data.Stride) * th;
            byte[] buf = new byte[bytes];
            Marshal.Copy(data.Scan0, buf, 0, bytes);

            int stride = data.Stride;
            byte[] alphas = new byte[tw * th];

            for (int y = 0; y < th; y++) {
                int row = y * stride;
                for (int x = 0; x < tw; x++) {
                    int idx = row + x * 4;
                    int b = buf[idx];
                    int gr = buf[idx + 1];
                    int r = buf[idx + 2];

                    int mScore = Math.Min(r, b) - gr;
                    int alpha = 255;

                    if (mScore >= 115) {
                        alpha = 0;
                        buf[idx] = 0;
                        buf[idx + 1] = 0;
                        buf[idx + 2] = 0;
                        buf[idx + 3] = 0;
                    } else if (mScore > 18) {
                        double t = (mScore - 18.0) / (115.0 - 18.0);
                        // slightly steeper curve to remove outer magenta fringe cleanly
                        double aNorm = Math.Pow(1.0 - t, 1.25);
                        alpha = (int)Math.Round(255.0 * aNorm);
                        if (alpha < 6) {
                            alpha = 0;
                            buf[idx] = 0; buf[idx + 1] = 0; buf[idx + 2] = 0; buf[idx + 3] = 0;
                        } else {
                            // Unmix magenta background (255, 0, 255) * (1 - aNorm)
                            double inv = 1.0 - aNorm;
                            double nr = (r - 255.0 * inv) / aNorm;
                            double ng = gr / aNorm;
                            double nb = (b - 255.0 * inv) / aNorm;
                            // Neutralize magenta spill without ever leaving a green cast
                            if (Math.Min(nr, nb) > ng) {
                                double neutral = Math.Max(0.0, Math.Min(255.0, ng));
                                nr = Math.Min(nr, neutral + 6.0);
                                nb = Math.Min(nb, neutral + 4.0);
                                ng = Math.Min(ng, (nr + nb) * 0.5);
                            }
                            buf[idx] = (byte)Math.Max(0, Math.Min(255, (int)Math.Round(nb)));
                            buf[idx + 1] = (byte)Math.Max(0, Math.Min(255, (int)Math.Round(ng)));
                            buf[idx + 2] = (byte)Math.Max(0, Math.Min(255, (int)Math.Round(nr)));
                            buf[idx + 3] = (byte)alpha;
                        }
                    } else {
                        buf[idx + 3] = 255;
                    }
                    alphas[y * tw + x] = (byte)alpha;
                }
            }

            // Second pass: neutral despill on 3px border pixels touching transparent pixels
            for (int y = 3; y < th - 3; y++) {
                int row = y * stride;
                for (int x = 3; x < tw - 3; x++) {
                    int a = alphas[y * tw + x];
                    if (a == 0) continue;
                    bool nearTrans = (
                        alphas[(y - 1) * tw + x] < 220 || alphas[(y + 1) * tw + x] < 220 ||
                        alphas[y * tw + (x - 1)] < 220 || alphas[y * tw + (x + 1)] < 220 ||
                        alphas[(y - 2) * tw + x] < 120 || alphas[(y + 2) * tw + x] < 120 ||
                        alphas[y * tw + (x - 2)] < 120 || alphas[y * tw + (x + 2)] < 120 ||
                        alphas[(y - 3) * tw + x] < 60  || alphas[(y + 3) * tw + x] < 60  ||
                        alphas[y * tw + (x - 3)] < 60  || alphas[y * tw + (x + 3)] < 60
                    );
                    if (nearTrans) {
                        int idx = row + x * 4;
                        int b = buf[idx];
                        int gr = buf[idx + 1];
                        int r = buf[idx + 2];
                        int mScore = Math.Min(r, b) - gr;
                        if (mScore > 5) {
                            int nr = Math.Min(r, gr + 3);
                            int nb = Math.Min(b, gr + 2);
                            int ng = Math.Min(gr, (nr + nb) / 2);
                            buf[idx] = (byte)nb;
                            buf[idx + 1] = (byte)ng;
                            buf[idx + 2] = (byte)nr;
                        }
                    }
                }
            }

            Marshal.Copy(buf, 0, data.Scan0, bytes);
            dst.UnlockBits(data);
            dst.Save(outPath, ImageFormat.Png);
        }
    }
}
"@

Add-Type -TypeDefinition $csharp -ReferencedAssemblies System.Drawing
$dir = Split-Path -Parent $OutputPath
if (!(Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
[ChromaKeyer]::Process($InputPath, $OutputPath, $TargetWidth, $TargetHeight)
Write-Output "Saved transparent PNG: $OutputPath"

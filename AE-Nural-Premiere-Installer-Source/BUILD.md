# AE Nural Premiere installer source

This archive contains the Premiere extension files and the Windows setup build sources.

On Windows, extract this archive and open PowerShell in the extracted folder.
Use Python 3.11 or newer and the Windows .NET Framework compiler at
%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe.

Build the EXE and a distribution ZIP:

    python prepare_premiere_release.py --version 0.6.11 --zip

The results are written to the premiere-release folder. The source directory name
is fixed for packaging. The --version option sets the version embedded in the
panel, caption service, and setup.

For a signed release, pass --publisher-subject with the Authenticode publisher
subject when building, then sign the generated EXE. Build the distribution ZIP
from the signed EXE if you plan to distribute it as a ZIP.

The website backend is maintained separately. Its Premiere account API must be
deployed and enabled before real account pairing can work:
https://github.com/faisalhere-afk/aenural-website/tree/premiere/free-plan-quotas

using System.Data.SqlClient;

public class PayerRepository
{
    public void Delete(int id)
    {
        var cmd = CommandSolver(conn, "[dbo].[Payer_Delete]");
        cmd.ExecuteNonQuery();
    }

    public void RunReport()
    {
        var name = "[dbo].[PRC_BILL_GenerateReport]";
        ExecuteReader(name);
    }

    public void ExecLiteral()
    {
        var sql = "exec [dbo].[PRC_PAY_SettleBatch]";
        ExecuteScalar(sql);
    }

    public void UseFunction()
    {
        CommandSolver(conn, "[dbo].[FN_PAY_ComputeBalance]");
    }

    public void BodyOnlyStrong()
    {
        // High-signal name in a literal without a known execute callee.
        var leftover = "PRC_ORD_CleanupDraft";
        Log(leftover);
    }

    public void Noise()
    {
        // Comment-only PRC_/FN_ must not become calls-sql-strong.
        // Historical note: PRC_LEGACY_DoNotIndex and FN_LEGACY_SkipMe.
        var constraint = "FK_Payer_Address";
        var primary = "PK_Payer";
        var reportNoise = "RPT_Payer_Summary";
        var identity = "IDENTITY_INSERT";
        Log(constraint);
        Log(primary);
        Log(reportNoise);
        Log(identity);
    }
}

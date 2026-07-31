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

    public void RptUtilization()
    {
        // API-first: known execute callee + RPT_ → calls-sql-strong.
        CommandSolver(conn, "[dbo].[RPT_PRIOR_AUTHORIZATION_UTILIZATION]");
    }

    public void SpAtApi()
    {
        // SP_ is not strong-by-prefix, but API-first still promotes.
        CommandSolver(conn, "[dbo].[SP_Custom_ReportHelper]");
    }

    public void BodyOnlyStrong()
    {
        // High-signal name in a literal without a known execute callee.
        var leftover = "PRC_ORD_CleanupDraft";
        Log(leftover);
    }

    public void BodyOnlyRpt()
    {
        // Weak body accepts RPT_ (strong-by-prefix).
        var leftover = "RPT_Payer_Summary";
        Log(leftover);
    }

    public void Noise()
    {
        // Comment-only PRC_/FN_ must not become calls-sql-strong.
        // Historical note: PRC_LEGACY_DoNotIndex and FN_LEGACY_SkipMe.
        var constraint = "FK_Payer_Address";
        var primary = "PK_Payer";
        // Weak body skips SP_ (v1); only API-first promotes SP_*.
        var spNoise = "SP_DoNotWeakIndex";
        var identity = "IDENTITY_INSERT";
        Log(constraint);
        Log(primary);
        Log(spNoise);
        Log(identity);
    }
}

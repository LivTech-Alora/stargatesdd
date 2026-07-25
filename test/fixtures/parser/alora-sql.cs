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

    public void Noise()
    {
        // FK_* should not become calls-sql-strong
        var constraint = "FK_Payer_Address";
        Log(constraint);
    }
}

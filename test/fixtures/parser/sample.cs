public class FooController : BaseController
{
    public void Index()
    {
        Load();
        View();
    }
}

public class PatientService : IPatientService
{
    public string Load()
    {
        return "ok";
    }
}

public interface IPatientService
{
    string Load();
}

package br.com.senai.analise.ppc.config;

import java.io.InputStream;
import java.util.List;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import com.fasterxml.jackson.databind.ObjectMapper;
import br.com.senai.analise.ppc.entity.PpcDisciplina;
import br.com.senai.analise.ppc.entity.PpcMatriz;
import br.com.senai.analise.ppc.repository.PpcMatrizRepository;

@Component
public class PpcDataInitializer implements CommandLineRunner {
    private final PpcMatrizRepository repository;
    private final ObjectMapper objectMapper;
    public PpcDataInitializer(PpcMatrizRepository repository, ObjectMapper objectMapper) {
        this.repository = repository; this.objectMapper = objectMapper;
    }

    @Override
    @Transactional
    public void run(String... args) throws Exception {
        try (InputStream input = new ClassPathResource("data/ppcs-iniciais.json").getInputStream()) {
            List<PpcSeed> seeds = objectMapper.readerForListOf(PpcSeed.class).readValue(input);
            for (PpcSeed seed : seeds) {
                if (repository.existsById(seed.id())) continue;
                PpcMatriz matriz = new PpcMatriz();
                matriz.setId(seed.id()); matriz.setName(seed.name());
                matriz.setTotalHours(seed.totalHours()); matriz.setSubtitle(seed.subtitle());
                for (CourseSeed item : seed.courses()) {
                    PpcDisciplina course = new PpcDisciplina();
                    course.setId(item.id()); course.setCode(item.code()); course.setPeriod(item.period());
                    course.setName(item.name()); course.setCh(item.ch()); course.setSyllabus(item.syllabus());
                    matriz.addCourse(course);
                }
                repository.save(matriz);
            }
        }
    }
    public record PpcSeed(String id, String name, Integer totalHours, String subtitle, List<CourseSeed> courses) {}
    public record CourseSeed(String id, String code, String period, String name, Integer ch, String syllabus) {}
}
